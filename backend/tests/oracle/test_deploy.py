"""deploy.sh: pull, snapshot, migrate, start, health-gate, roll back (spec: Releases)."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from tests.oracle.conftest import ORACLE_PATH, parse_env, run_script

SCRIPT = ORACLE_PATH / "deploy.sh"
SQL = Path(__file__).resolve().parents[2] / "sql"
OLD = {
    "BACKEND_IMAGE": "ghcr.io/o/sanket-backend@sha256:" + "a" * 64,
    "ML_IMAGE": "ghcr.io/o/sanket-ml-api@sha256:" + "b" * 64,
    "FRONTEND_IMAGE": "ghcr.io/o/sanket-frontend@sha256:" + "c" * 64,
}
NEW = {
    "BACKEND_IMAGE": "ghcr.io/o/sanket-backend@sha256:" + "1" * 64,
    "ML_IMAGE": "ghcr.io/o/sanket-ml-api@sha256:" + "2" * 64,
    "FRONTEND_IMAGE": "ghcr.io/o/sanket-frontend@sha256:" + "3" * 64,
}
SECRETS = {
    "POSTGRES_SUPERUSER_PASSWORD": "pgsuper0123456789",
    "SANKET_APP_DB_PASSWORD": "appdb0123456789",
    "SANKET_SCHEDULER_DB_PASSWORD": "scheddb0123456789",
    "SANKET_PLATFORM_DB_PASSWORD": "platdb0123456789",
    "JWT_SECRET": "jwt0123456789abcdef",
    "METRICS_TOKEN": "metrics0123456789",
}


@pytest.fixture
def vm(tmp_path, fakes):
    home = tmp_path / "sanket"
    for sub in ("state", "backups", "initdb"):
        (home / sub).mkdir(parents=True)
    shutil.copytree(SQL, home / "sql")
    (home / "compose.yml").write_text("services: {}\n", encoding="utf-8")
    env = {
        **SECRETS,
        **OLD,
        "SANKET_DOMAIN": "sanket.example.com",
        "MIGRATION_DATABASE_URL": f"postgresql+asyncpg://postgres:{SECRETS['POSTGRES_SUPERUSER_PASSWORD']}@postgres:5432/sanket",
        "FIREBASE_PROJECT_ID": "sanket-prod",
        "FIREBASE_WEB_API_KEY": "AIzaPublicWebKey",
        "FIREBASE_AUTH_DOMAIN": "sanket-prod.firebaseapp.com",
        "FIREBASE_APP_ID": "1:23:web:45",
    }
    (home / ".env").write_text("".join(f"{k}={v}\n" for k, v in env.items()), encoding="utf-8")
    (home / "state" / "current").write_text(
        "".join(f"{k}={v}\n" for k, v in OLD.items()), encoding="utf-8"
    )
    fakes.commands("docker", "curl", "age")
    # postgres is running, so there is something to snapshot.
    fakes.rule("ps --status running -q postgres", out="pgcontainer\\n")
    return home, fakes


def deploy(home: Path, fakes, *refs: str, **extra: str):
    env = {**fakes.env, "SANKET_HOME": str(home), "HEALTH_INTERVAL_S": "0", **extra}
    return run_script(SCRIPT, *(refs or NEW.values()), env=env)


def index_of(calls: list[str], needle: str, start: int = 0) -> int:
    for i in range(start, len(calls)):
        if needle in calls[i]:
            return i
    raise AssertionError(f"no call contains {needle!r}:\n" + "\n".join(calls))


def test_happy_path_order(vm):
    home, fakes = vm
    result = deploy(home, fakes)
    assert result.returncode == 0, result.stderr
    calls = fakes.calls()
    pulls = [c for c in calls if c.startswith("docker pull ")]
    assert sorted(p.split()[-1] for p in pulls) == sorted(NEW.values())
    snap = index_of(calls, "exec -T postgres pg_dump")
    migrate = index_of(
        calls, "run --rm -e MIGRATION_DATABASE_URL backend python -m alembic upgrade head"
    )
    roles = index_of(calls, "exec -T postgres psql -U postgres -d sanket")
    up = index_of(calls, "up -d")
    probes = [
        index_of(calls, p)
        for p in ("backend:8000/livez", "backend:8000/health", "ml-api:8001/ready")
    ]
    assert index_of(calls, "docker pull") < snap < migrate < roles < up < min(probes)
    assert list((home / "backups").glob("pre-deploy-*.dump.age"))
    assert parse_env(home / "state" / "current") == NEW
    assert parse_env(home / "state" / "previous") == OLD
    # The boot unit reads .env, so the release is recorded there too.
    assert {k: parse_env(home / ".env")[k] for k in NEW} == NEW
    # ...and nothing else in .env is lost on the way.
    assert {k: parse_env(home / ".env")[k] for k in SECRETS} == SECRETS


def test_role_passwords_go_through_stdin(vm):
    home, fakes = vm
    assert deploy(home, fakes).returncode == 0
    piped = fakes.stdin()
    for role, key in (
        ("sanket_app", "SANKET_APP_DB_PASSWORD"),
        ("sanket_scheduler", "SANKET_SCHEDULER_DB_PASSWORD"),
        ("sanket_platform_read", "SANKET_PLATFORM_DB_PASSWORD"),
    ):
        assert f"ALTER ROLE {role} WITH PASSWORD '{SECRETS[key]}'" in piped, role


def test_refuses_a_blank_role_password(vm):
    # ALTER ROLE ... PASSWORD '' clears the password: the app would lose its
    # database on the next start. Stop before anything changes instead.
    home, fakes = vm
    env_file = home / ".env"
    text = env_file.read_text(encoding="utf-8")
    env_file.write_text(
        text.replace(
            f"SANKET_SCHEDULER_DB_PASSWORD={SECRETS['SANKET_SCHEDULER_DB_PASSWORD']}",
            "SANKET_SCHEDULER_DB_PASSWORD=",
        ),
        encoding="utf-8",
    )
    result = deploy(home, fakes)
    assert result.returncode == 2
    assert "SANKET_SCHEDULER_DB_PASSWORD" in result.stderr
    assert "ALTER ROLE" not in fakes.stdin()
    assert not any(c.rstrip().endswith(" up -d") for c in fakes.calls())


def test_migration_failure_changes_nothing(vm):
    home, fakes = vm
    env_before = (home / ".env").read_bytes()
    result = deploy(home, fakes, SHIM_FAIL="alembic")
    assert result.returncode == 2
    assert not [c for c in fakes.calls() if " up -d" in c]
    assert parse_env(home / "state" / "current") == OLD
    assert (home / ".env").read_bytes() == env_before


def test_unhealthy_release_rolls_back(vm):
    home, fakes = vm
    fakes.rule("backend:8000/health", code=1, times=10**6)
    result = deploy(home, fakes, HEALTH_TIMEOUT_S="1")
    assert result.returncode == 3
    ups = [c for c in fakes.calls() if " up -d" in c]
    assert len(ups) == 2
    assert parse_env(home / "state" / "current") == OLD
    assert {k: parse_env(home / ".env")[k] for k in OLD} == OLD
    assert "rolled back" in result.stderr


def test_slow_ml_is_waited_for(vm):
    home, fakes = vm
    fakes.rule("ml-api:8001/ready", code=1, times=5)
    result = deploy(home, fakes)
    assert result.returncode == 0, result.stderr
    assert sum("ml-api:8001/ready" in c for c in fakes.calls()) == 6


def test_default_health_budget_is_fifteen_minutes(vm):
    home, fakes = vm
    result = deploy(home, fakes)
    assert "within 900 s" in result.stdout


def test_keeps_two_image_generations(vm):
    home, fakes = vm
    stale = "ghcr.io/o/sanket-backend@sha256:" + "9" * 64
    listing = "\\n".join([stale, OLD["BACKEND_IMAGE"], NEW["BACKEND_IMAGE"]]) + "\\n"
    fakes.rule("image ls", out=listing)
    assert deploy(home, fakes).returncode == 0
    removed = [c for c in fakes.calls() if c.startswith("docker image rm")]
    assert removed == [f"docker image rm {stale}"]


def test_writes_runtime_config(vm):
    home, fakes = vm
    assert deploy(home, fakes).returncode == 0
    config = (home / "state" / "sanket-config.js").read_text(encoding="utf-8")
    assert config.startswith("window.__SANKET_CONFIG__ = ")
    for value in ("AIzaPublicWebKey", "sanket-prod.firebaseapp.com", "sanket-prod", "1:23:web:45"):
        assert value in config
    for value in SECRETS.values():
        assert value not in config


def test_initdb_leaves_out_the_dev_workspace(vm):
    # The dev seed has a published password and a subscription to 2036; a
    # production database must start with no workspace at all.
    home, fakes = vm
    assert deploy(home, fakes).returncode == 0
    initdb = {p.name: p.read_text(encoding="utf-8") for p in (home / "initdb").glob("*.sql")}
    assert "002_schema.sql" in initdb
    assert "003_rls_policies.sql" in initdb
    assert "011_dev_subscription.sql" not in initdb
    assert "013_sandbox_user.sql" not in initdb
    assert "INSERT INTO industries" in initdb["004_seed.sql"]
    joined = "\n".join(initdb.values())
    assert "INSERT INTO tenants" not in joined
    assert "INSERT INTO users" not in joined


def test_secrets_never_in_argv(vm):
    home, fakes = vm
    assert deploy(home, fakes).returncode == 0
    argv = "\n".join(fakes.calls())
    for value in SECRETS.values():
        assert value not in argv


def test_refs_must_be_digests(vm):
    home, fakes = vm
    result = deploy(
        home, fakes, "ghcr.io/o/sanket-backend:latest", NEW["ML_IMAGE"], NEW["FRONTEND_IMAGE"]
    )
    assert result.returncode == 1
    assert "@sha256:" in result.stderr
    assert fakes.calls() == []


def test_unreadable_firebase_blocks_deploy_before_snapshot(vm):
    home, fakes = vm
    result = deploy(home, fakes, SHIM_FAIL="test -r /run/secrets/firebase.json")
    assert result.returncode == 2
    assert "firebase.json" in result.stderr
    assert not any("pg_dump" in c or "alembic" in c or " up -d" in c for c in fakes.calls())


@pytest.mark.parametrize(
    "probe",
    [
        "frontend:8080/healthz",
        "arq --check",
        "127.0.0.1:2019",
        "api/v1/health",
        "https://sanket.example.com/healthz",
        "git_sha",
    ],
)
def test_any_failed_probe_rolls_back_without_promoting_refs(vm, probe):
    home, fakes = vm
    before = (home / ".env").read_bytes()
    result = deploy(home, fakes, SHIM_FAIL=probe, HEALTH_TIMEOUT_S="0", DEPLOY_SHA="a" * 40)
    assert result.returncode == 3
    assert (home / ".env").read_bytes() == before
    assert parse_env(home / "state/current") == OLD
    assert not (home / "state/previous").exists()
    assert any(probe in call for call in fakes.calls())


def test_candidate_is_not_persisted_before_verification():
    source = SCRIPT.read_text()
    assert source.index('set_env_refs "$@"') > source.index(
        'wait_healthy "$HEALTH_TIMEOUT_S" "${DEPLOY_SHA:-}"'
    )
    assert 'mktemp "$STATE/' in source
    assert '>"$STATE/current"' not in source
    assert '>"$STATE/previous"' not in source


def test_manual_rollback_checks_receipt_and_skips_migration(vm):
    home, fakes = vm
    (home / "state" / "previous").write_text("".join(f"{k}={v}\n" for k, v in NEW.items()))
    assert deploy(home, fakes, "--rollback", *OLD.values()).returncode != 0
    result = deploy(home, fakes, "--rollback", *NEW.values())
    assert result.returncode == 0, result.stderr
    assert parse_env(home / "state" / "current") == NEW
    assert not any("alembic" in c for c in fakes.calls())


def test_encrypted_snapshot_and_seed_split(vm):
    home, fakes = vm
    assert deploy(home, fakes).returncode == 0
    assert list((home / "backups").glob("pre-deploy-*.dump.age"))
    assert (SQL / "010_dev_tenant.sql").exists()
    assert "DEV TENANT" not in (SQL / "004_seed.sql").read_text()
