"""backup.sh and restore-drill.sh (spec: Backups and recovery).

Run against fake docker, age, rclone and curl: the database dump is a canned
string, so what reaches age, rclone and Healthchecks.io can be checked.
"""

from __future__ import annotations

import os
import re
import subprocess
import time
from pathlib import Path

import pytest

from tests.oracle.conftest import ORACLE_PATH, Fakes, _bash, run_script

BACKUP = ORACLE_PATH / "backup.sh"
DRILL = ORACLE_PATH / "restore-drill.sh"
REMOTE = "oci:sanket-backups"
HC_BACKUP = "https://hc-ping.com/backup-check"
HC_DRILL = "https://hc-ping.com/drill-check"
SECRET_KEY = "AGE-SECRET-KEY-1NEVERONARGV"
# revision|tenants|users|historical_sales|forecast_results
LIVE_ROW = "0049_drop_razorpay|5|23|1000|400"
DAY = 24 * 60 * 60


@pytest.fixture
def home(tmp_path: Path) -> Path:
    home = tmp_path / "sanket"
    for sub in ("secrets", "backups", "state"):
        (home / sub).mkdir(parents=True)
    key = home / "secrets" / "backup.agekey"
    key.write_text(f"# public key: age1recipient\n{SECRET_KEY}\n", encoding="utf-8")
    (home / "secrets" / "backup.agekey.pub").write_text("age1recipient\n", encoding="utf-8")
    (home / "compose.yml").write_text("services: {}\n", encoding="utf-8")
    env = {
        "RCLONE_REMOTE": REMOTE,
        "BACKUP_IDENTITY_FILE": key.as_posix(),
        "HC_BACKUP_URL": HC_BACKUP,
        "HC_DRILL_URL": HC_DRILL,
    }
    (home / ".env").write_text("".join(f"{k}={v}\n" for k, v in env.items()), encoding="utf-8")
    return home


@pytest.fixture
def vm(fakes: Fakes) -> Fakes:
    fakes.commands("docker", "age", "rclone", "curl")
    fakes.rule("ps -q postgres", out="pgcontainer\\n")
    fakes.rule("docker inspect", out="pgvector/pgvector:pg16\\n")
    return fakes


def run(script: Path, home: Path, fakes: Fakes, **extra: str):
    env = {**fakes.env, "SANKET_HOME": str(home), "RCLONE_CONFIG": "", **extra}
    return run_script(script, env=env)


def ist_month() -> str:
    """The month as the script names it (same bash, same clock)."""
    return subprocess.run(  # noqa: S603 - the test's own bash
        [_bash(), "-c", "TZ=Asia/Kolkata date +%Y%m"], capture_output=True, text=True, check=True
    ).stdout.strip()


# --- backup.sh ---------------------------------------------------------------


@pytest.fixture
def backup_vm(vm: Fakes) -> Fakes:
    vm.rule("count(*)", out=f"{LIVE_ROW}\\n")
    vm.rule("pg_dumpall", out="CREATE ROLE sanket_app;\\n")
    vm.rule("pg_dump -U", out="PGDMP-the-whole-database")
    return vm


def copies(fakes: Fakes) -> list[list[str]]:
    return [c.split()[2:4] for c in fakes.calls() if c.startswith("rclone copy")]


def test_encrypts_before_upload(home, backup_vm):
    result = run(BACKUP, home, backup_vm)
    assert result.returncode == 0, result.stderr

    uploads = copies(backup_vm)
    assert uploads, "nothing was uploaded"
    for source, _ in uploads:
        assert source.endswith(".age"), f"uploaded {source} unencrypted"
    names = {Path(dest).name for _, dest in uploads if "/daily/" in dest}
    stem = re.compile(r"sanket-\d{8}-\d{4}\.(dump|roles|manifest)\.age")
    assert len(names) == 3, names
    assert all(stem.fullmatch(n) for n in names), names

    ages = [c for c in backup_vm.calls() if c.startswith("age ")]
    assert ages
    for call in ages:
        assert "-R " in call, call
        assert call.split()[-1].endswith("backup.agekey.pub"), call
    for call in backup_vm.calls():
        assert SECRET_KEY not in call
        assert not re.search(r"^age .*(-p\b|--passphrase)", call)
    piped = backup_vm.stdin()
    for streamed in ("age -R", "PGDMP-the-whole-database", "CREATE ROLE"):
        assert streamed in piped, streamed
    for recorded in ("taken_at=", "historical_sales=1000", "revision=0049_drop_razorpay"):
        assert recorded in piped, recorded

    local = sorted(p.name for p in (home / "backups").iterdir())
    assert local
    assert all(n.endswith(".age") for n in local), local


def test_pings_success_and_failure(home, backup_vm):
    ok = run(BACKUP, home, backup_vm)
    assert ok.returncode == 0, ok.stderr
    pings = [c for c in backup_vm.calls() if c.startswith("curl ")]
    assert pings
    assert pings[-1].endswith(HC_BACKUP), pings

    backup_vm.log.unlink()
    for done in (home / "backups").iterdir():
        done.unlink()
    broken = run(BACKUP, home, backup_vm, SHIM_FAIL="pg_dump -U")
    assert broken.returncode != 0
    calls = backup_vm.calls()
    pings = [c for c in calls if c.startswith("curl ")]
    assert pings
    assert pings[-1].endswith(f"{HC_BACKUP}/fail"), pings
    assert "backup failed during: database dump" in backup_vm.stdin()
    assert not [c for c in calls if c.startswith("rclone copy")], "uploaded after a failed dump"
    # No half-written set is left for restore.sh to offer.
    assert list((home / "backups").iterdir()) == []


def test_refuses_without_a_remote(home, backup_vm):
    env_file = home / ".env"
    env_file.write_text(env_file.read_text(encoding="utf-8").replace(REMOTE, ""), encoding="utf-8")
    result = run(BACKUP, home, backup_vm)
    assert result.returncode != 0
    assert "RCLONE_REMOTE" in result.stderr
    assert backup_vm.calls()[-1].endswith(f"{HC_BACKUP}/fail")


def test_keeps_the_local_folder_private(home, backup_vm):
    # deploy.sh and restore.sh leave unencrypted snapshots in backups/.
    backup_vm.commands("chmod")
    assert run(BACKUP, home, backup_vm).returncode == 0
    modes = [c.split() for c in backup_vm.calls() if c.startswith("chmod ")]
    assert any(m[1] == "700" and Path(m[2]) == home / "backups" for m in modes), modes


def test_prunes_local_only_with_public_key(home, backup_vm):
    (home / "secrets" / "backup.agekey").unlink()
    backups = home / "backups"
    old = [backups / "sanket-20261201-0200.dump.age", backups / "pre-deploy-20261201-000000.dump"]
    recent = backups / "sanket-20261210-0200.dump.age"
    for path, age_days in ((old[0], 8), (old[1], 9), (recent, 6)):
        path.write_text("x", encoding="utf-8")
        stamp = time.time() - age_days * DAY
        os.utime(path, (stamp, stamp))

    result = run(BACKUP, home, backup_vm)
    assert result.returncode == 0, result.stderr
    assert not any(p.exists() for p in old)
    assert recent.exists()
    calls = backup_vm.calls()
    assert not any(c.startswith("rclone delete") for c in calls)


def test_first_backup_of_the_month_goes_to_monthly(home, backup_vm):
    assert run(BACKUP, home, backup_vm).returncode == 0
    monthly = sorted(Path(dest).name for _, dest in copies(backup_vm) if "/monthly/" in dest)
    month = ist_month()
    assert monthly == [f"sanket-{month}.{k}.age" for k in ("dump", "manifest", "roles")]


def test_later_backups_of_the_month_skip_monthly(home, backup_vm):
    backup_vm.rule(f"lsf --files-only {REMOTE}/monthly/", out=f"sanket-{ist_month()}.dump.age\\n")
    assert run(BACKUP, home, backup_vm).returncode == 0
    assert not [d for _, d in copies(backup_vm) if "/monthly/" in d]


def test_archives_ml_artifacts_weekly(home, backup_vm):
    assert run(BACKUP, home, backup_vm).returncode == 0
    tar = [c for c in backup_vm.calls() if c.startswith("docker run") and " tar " in c]
    assert len(tar) == 1, tar
    assert "--network none" in tar[0]
    assert "sanket_ml_artifacts:/data/artifacts:ro" in tar[0]
    sent = [d for s, d in copies(backup_vm) if "/artifacts/" in d]
    assert len(sent) == 1, sent
    assert re.search(r"/artifacts/ml-\d{8}\.tar\.age$", sent[0]), sent

    backup_vm.log.unlink()
    backup_vm.rule(
        f"lsf --files-only --max-age 7d {REMOTE}/artifacts/", out="ml-20261213.tar.age\\n"
    )
    assert run(BACKUP, home, backup_vm).returncode == 0
    assert not [c for c in backup_vm.calls() if " tar " in c], "archived twice in a week"


# --- restore-drill.sh --------------------------------------------------------

STEM = "sanket-20261220-0200"
MANIFEST = "\\n".join(
    [
        "taken_at=2001-12-20T02:00:05+05:30",
        "revision=0049_drop_razorpay",
        "tenants=5",
        "users=23",
        "historical_sales=1000",
        "forecast_results=400",
    ]
)


@pytest.fixture
def drill_vm(vm: Fakes) -> Fakes:
    listing = "\\n".join(
        f"sanket-2026121{d}-0200.{k}.age" for d in (8, 9) for k in ("dump", "manifest", "roles")
    )
    vm.rule(
        f"lsf --files-only {REMOTE}/daily/",
        out=f"{listing}\\n{STEM}.dump.age\\n{STEM}.manifest.age\\n",
    )
    vm.rule("manifest.age", out=f"{MANIFEST}\\n")
    return vm


def restored(
    fakes: Fakes, row: str = LIVE_ROW, roles: str = "f|f", live_revision: str = "0049_drop_razorpay"
) -> Fakes:
    fakes.rule("pg_roles", out=f"{roles}\\n")
    fakes.rule("exec -T postgres psql", out=f"{live_revision}\\n")
    fakes.rule("count(*)", out=f"{row}\\n")
    return fakes


def container_lifecycle(fakes: Fakes) -> tuple[str, str]:
    calls = fakes.calls()
    started = [c for c in calls if c.startswith("docker run")]
    removed = [c for c in calls if c.startswith("docker rm -fv")]
    assert len(started) == 1, calls
    assert len(removed) == 1, calls
    name = re.search(r"--name (\S+)", started[0]).group(1)
    assert removed[0].split()[-1] == name
    assert calls.index(removed[0]) > calls.index(started[0])
    return started[0], name


def test_drill_passes_on_matching_counts(home, drill_vm):
    result = run(DRILL, home, restored(drill_vm))
    assert result.returncode == 0, result.stderr + result.stdout
    calls = drill_vm.calls()
    fetched = [c for c in calls if c.startswith("rclone copyto")]
    assert sorted(Path(c.split()[2]).name for c in fetched) == sorted(
        f"{STEM}.{k}.age" for k in ("dump", "manifest", "roles")
    )
    started, _ = container_lifecycle(drill_vm)
    assert "--network none" in started
    assert "pgvector/pgvector:pg16" in started
    decrypts = [c for c in calls if c.startswith("age ")]
    assert decrypts
    for call in decrypts:
        assert " -d " in call, call
        assert " -o " not in call, "wrote a decrypted copy to disk"
    assert any("pg_restore -U postgres -d postgres --create" in c for c in calls)
    pings = [c for c in calls if c.startswith("curl ")]
    assert pings
    assert pings[-1].endswith(HC_DRILL)


def test_drill_fails_on_drift(home, drill_vm):
    result = run(DRILL, home, restored(drill_vm, row="0049_drop_razorpay|5|23|980|400"))
    assert result.returncode != 0
    assert "historical_sales" in result.stderr
    assert drill_vm.calls()[-1].endswith(f"{HC_DRILL}/fail")
    container_lifecycle(drill_vm)


def test_drill_allows_one_percent(home, drill_vm):
    result = run(DRILL, home, restored(drill_vm, row="0049_drop_razorpay|5|23|990|400"))
    assert result.returncode == 0, result.stderr


def test_drill_fails_if_app_role_can_bypass_rls(home, drill_vm):
    result = run(DRILL, home, restored(drill_vm, roles="f|t"))
    assert result.returncode != 0
    assert "sanket_app" in result.stderr
    assert drill_vm.calls()[-1].endswith(f"{HC_DRILL}/fail")
    container_lifecycle(drill_vm)


def test_drill_fails_when_the_app_role_is_missing(home, drill_vm):
    result = run(DRILL, home, restored(drill_vm, roles=""))
    assert result.returncode != 0
    assert "sanket_app" in result.stderr


def test_drill_fails_when_live_has_moved_to_another_revision(home, drill_vm):
    result = run(DRILL, home, restored(drill_vm, live_revision="0050_next"))
    assert result.returncode != 0
    assert "0050_next" in result.stderr


def test_drill_fails_without_any_backup(home, vm):
    result = run(DRILL, home, restored(vm))
    assert result.returncode != 0
    assert "no backup" in result.stderr
    assert vm.calls()[-1].endswith(f"{HC_DRILL}/fail")


def test_off_box_drill_needs_no_live_db(home, drill_vm):
    with (home / ".env").open("a") as env:
        env.write("\nDRILL_POSTGRES_IMAGE=pgvector/pgvector:pg16@sha256:" + "a"*64 + "\n")
    result = run(DRILL, home, restored(drill_vm))
    assert result.returncode == 0, result.stderr
    assert not any("docker compose" in c for c in drill_vm.calls())


def test_failed_listing_cannot_overwrite_monthly(home, backup_vm):
    assert run(BACKUP, home, backup_vm, SHIM_FAIL="lsf").returncode != 0
    assert not any("/monthly/" in dest for _, dest in copies(backup_vm))


def test_consistent_snapshot_and_mlflow(home, backup_vm):
    assert run(BACKUP, home, backup_vm).returncode == 0
    assert any("--snapshot=00000001-00000001-1" in c for c in backup_vm.calls())
    assert any("sanket_mlflow_runs:" in c for c in backup_vm.calls())


def test_drill_is_bounded(home, drill_vm):
    assert run(DRILL, home, restored(drill_vm)).returncode == 0
    cmd, _ = container_lifecycle(drill_vm)
    assert "--memory 768m" in cmd
    assert "shared_buffers=128MB" in cmd
    assert all("ON_ERROR_STOP=1" in c for c in drill_vm.calls() if " psql " in c)
