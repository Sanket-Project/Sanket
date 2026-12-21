"""restore.sh: replace the live database with a backup (spec: Backups and recovery)."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.oracle.conftest import ORACLE_PATH, Fakes, run_script

RESTORE = ORACLE_PATH / "restore.sh"
REMOTE = "oci:sanket-backups"
LOCAL = "sanket-20261220-0200"
PASSWORDS = {
    "SANKET_APP_DB_PASSWORD": "appdb0123456789",
    "SANKET_SCHEDULER_DB_PASSWORD": "scheddb0123456789",
    "SANKET_PLATFORM_DB_PASSWORD": "platdb0123456789",
}
MANIFEST = (
    "taken_at=2026-12-20T02:00:05+05:30\\nrevision=0049_drop_razorpay\\ntenants=5\\nusers=23\\n"
)


@pytest.fixture
def vm(tmp_path: Path, fakes: Fakes):
    home = tmp_path / "sanket"
    for sub in ("secrets", "backups", "state"):
        (home / sub).mkdir(parents=True)
    key = home / "secrets" / "backup.agekey"
    key.write_text("AGE-SECRET-KEY-1RESTORE\n", encoding="utf-8")
    (home / "secrets" / "backup.agekey.pub").write_text("age1recipient\n", encoding="utf-8")
    (home / "compose.yml").write_text("services: {}\n", encoding="utf-8")
    env = {
        **PASSWORDS,
        "SANKET_DOMAIN": "sanket.example.com",
        "RCLONE_REMOTE": REMOTE,
        "BACKUP_IDENTITY_FILE": key.as_posix(),
        "MIGRATION_DATABASE_URL": "postgresql+asyncpg://postgres:pw@postgres:5432/sanket",
        "BACKEND_IMAGE": "ghcr.io/o/sanket-backend@sha256:" + "a" * 64,
    }
    (home / ".env").write_text("".join(f"{k}={v}\n" for k, v in env.items()), encoding="utf-8")
    for kind in ("dump", "roles", "manifest"):
        (home / "backups" / f"{LOCAL}.{kind}.age").write_text("encrypted", encoding="utf-8")
    fakes.commands("docker", "age", "rclone", "curl")
    fakes.rule("manifest.age", out=f"{MANIFEST}")
    fakes.rule("FROM pg_database", out="1\\n")
    return home, fakes


def restore(home: Path, fakes: Fakes, *args: str, answers: str, **extra: str):
    env = {
        **fakes.env,
        "SANKET_HOME": str(home),
        "RCLONE_CONFIG": "",
        "HEALTH_INTERVAL_S": "0",
        **extra,
    }
    return run_script(RESTORE, *args, env=env, stdin=answers)


def index_of(calls: list[str], needle: str, start: int = 0) -> int:
    for i in range(start, len(calls)):
        if needle in calls[i]:
            return i
    raise AssertionError(f"no call after #{start} contains {needle!r}:\n" + "\n".join(calls))


def decrypted(fakes: Fakes) -> set[str]:
    # A pipe's two ends log in either order, so look for the decrypt itself.
    return {Path(c.split()[-1]).name for c in fakes.calls() if c.startswith("age -d -i ")}


def changed_anything(fakes: Fakes) -> bool:
    calls = fakes.calls()
    risky = (" stop ", "dropdb", "pg_restore", " up -d")
    return any(r in c for c in calls for r in risky) or "ALTER ROLE" in fakes.stdin()


def test_refuses_unless_the_database_name_is_typed(vm):
    home, fakes = vm
    result = restore(home, fakes, answers="1\nyes\n")
    assert result.returncode != 0
    assert "Nothing changed" in result.stderr
    assert not changed_anything(fakes)


def test_shows_what_the_backup_holds_before_asking(vm):
    home, fakes = vm
    result = restore(home, fakes, answers="1\nno\n")
    assert "tenants=5" in result.stdout
    assert f"{LOCAL}.dump.age" in result.stdout


def test_restores_in_order(vm):
    home, fakes = vm
    result = restore(home, fakes, answers="1\nsanket\n")
    assert result.returncode == 0, result.stderr
    calls = fakes.calls()
    at = index_of(calls, " stop backend worker ml-api frontend")
    at = index_of(calls, "pg_dump -U postgres -d sanket -Fc", at)
    at = index_of(calls, "psql -U postgres -d postgres -q", at)
    at = index_of(calls, "dropdb -U postgres --force --if-exists sanket", at)
    at = index_of(calls, "pg_restore -U postgres -d postgres --create", at)
    assert decrypted(fakes) == {f"{LOCAL}.manifest.age", f"{LOCAL}.roles.age", f"{LOCAL}.dump.age"}
    at = index_of(calls, "alembic upgrade head", at)
    at = index_of(calls, "psql -U postgres -d sanket -v ON_ERROR_STOP=1", at)
    at = index_of(calls, "up -d", at)
    assert calls[at].rstrip().endswith(" up -d"), calls[at]
    index_of(calls, "wget", at)
    for role, key in (
        ("sanket_app", "SANKET_APP_DB_PASSWORD"),
        ("sanket_platform_read", "SANKET_PLATFORM_DB_PASSWORD"),
    ):
        assert f"ALTER ROLE {role} WITH PASSWORD '{PASSWORDS[key]}'" in fakes.stdin()
    assert [p.name for p in (home / "backups").glob("pre-restore-*.dump.age")], (
        "no snapshot of the old database"
    )


def test_a_failed_restore_leaves_the_app_stopped(vm):
    home, fakes = vm
    result = restore(home, fakes, answers="1\nsanket\n", SHIM_FAIL="pg_restore")
    assert result.returncode != 0
    assert "pre-restore-" in result.stderr
    assert not [c for c in fakes.calls() if c.rstrip().endswith(" up -d")]
    assert "ALTER ROLE" not in fakes.stdin()


def test_restores_a_named_remote_backup(vm):
    home, fakes = vm
    result = restore(home, fakes, "daily/sanket-20261219-0200.dump.age", answers="sanket\n")
    assert result.returncode == 0, result.stderr
    fetched = sorted(c.split()[2] for c in fakes.calls() if c.startswith("rclone copyto"))
    assert fetched == [
        f"{REMOTE}/daily/sanket-20261219-0200.{k}.age" for k in ("dump", "manifest", "roles")
    ]
    index_of(fakes.calls(), "pg_restore")
    assert "sanket-20261219-0200.dump.age" in decrypted(fakes)


def test_lists_local_then_remote_choices(vm):
    home, fakes = vm
    fakes.rule(
        f"lsf --files-only {REMOTE}/daily/",
        out=f"{LOCAL}.dump.age\\n{LOCAL}.roles.age\\nsanket-20261219-0200.dump.age\\n",
    )
    fakes.rule(f"lsf --files-only {REMOTE}/monthly/", out="sanket-202611.dump.age\\n")
    result = restore(home, fakes, answers="4\nsanket\n")
    assert result.returncode == 0, result.stderr
    listing = [
        line.split(")", 1)[1].strip() for line in result.stdout.splitlines() if ")" in line[:6]
    ]
    assert listing[1:] == [
        f"daily/{LOCAL}.dump.age",
        "daily/sanket-20261219-0200.dump.age",
        "monthly/sanket-202611.dump.age",
    ]
    assert listing[0].endswith(f"backups/{LOCAL}.dump.age")
    assert f"{REMOTE}/monthly/sanket-202611.dump.age" in [
        c.split()[2] for c in fakes.calls() if c.startswith("rclone copyto")
    ]


def test_needs_a_release_first(vm):
    # On a fresh VM deploy.sh has to run once: it creates the database and
    # records the images compose starts.
    home, fakes = vm
    env_file = home / ".env"
    env_file.write_text(
        "".join(
            line + "\n"
            for line in env_file.read_text(encoding="utf-8").splitlines()
            if not line.startswith("BACKEND_IMAGE=")
        ),
        encoding="utf-8",
    )
    result = restore(home, fakes, answers="1\nsanket\n")
    assert result.returncode != 0
    assert "deploy.sh" in result.stderr
    assert not changed_anything(fakes)


def test_restore_fails_fast_and_stops_training(vm):
    home, fakes = vm
    assert restore(home, fakes, answers="1\nsanket\n").returncode == 0
    assert any(" stop " in c and "release-worker" in c for c in fakes.calls())
    assert all("ON_ERROR_STOP=1" in c for c in fakes.calls() if " psql " in c)
    assert list((home / "backups").glob("pre-restore-*.dump.age"))
