"""make-env.sh writes the VM's .env once, with fresh secrets (spec: Layout)."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from sqlalchemy.engine import make_url

from tests.oracle.conftest import ORACLE_PATH, Fakes, parse_env, run_script

SCRIPT = ORACLE_PATH / "make-env.sh"
REQUIRED = {
    "SANKET_DOMAIN",
    "POSTGRES_SUPERUSER_PASSWORD",
    "SANKET_APP_DB_PASSWORD",
    "SANKET_SCHEDULER_DB_PASSWORD",
    "SANKET_PLATFORM_DB_PASSWORD",
    "SANKET_REPLICATION_PASSWORD",
    "DATABASE_URL",
    "MIGRATION_DATABASE_URL",
    "SCHEDULER_DATABASE_URL",
    "PLATFORM_DATABASE_URL",
    "ML_DATABASE_URL",
    "REDIS_PASSWORD",
    "REDIS_URL",
    "JWT_SECRET",
    "ML_SERVICE_TOKEN",
    "METRICS_TOKEN",
    "OPS_HEALTH_TOKEN",
    "INTEGRATION_ENCRYPTION_KEY",
    "ML_ARTIFACT_SIGNING_KEY",
    "GRAFANA_PASSWORD",
    "FIREBASE_PROJECT_ID",
    "FIREBASE_WEB_API_KEY",
    "FIREBASE_AUTH_DOMAIN",
    "FIREBASE_APP_ID",
    "DEEPSEEK_API_KEY",
    "BACKUP_IDENTITY_FILE",
    "RCLONE_REMOTE",
    "HC_BACKUP_URL",
    "HC_DRILL_URL",
    "HC_WATCHDOG_URL",
    "SENTRY_DSN",
    "BACKEND_IMAGE",
    "ML_IMAGE",
    "FRONTEND_IMAGE",
    "STANDBY_PRIVATE_IP",
}
LONG_SECRETS = (
    "JWT_SECRET",
    "ML_SERVICE_TOKEN",
    "METRICS_TOKEN",
    "INTEGRATION_ENCRYPTION_KEY",
    "ML_ARTIFACT_SIGNING_KEY",
)
GENERATED = (
    *LONG_SECRETS,
    "OPS_HEALTH_TOKEN",
    "POSTGRES_SUPERUSER_PASSWORD",
    "SANKET_APP_DB_PASSWORD",
    "SANKET_SCHEDULER_DB_PASSWORD",
    "SANKET_PLATFORM_DB_PASSWORD",
    "SANKET_REPLICATION_PASSWORD",
    "REDIS_PASSWORD",
    "GRAFANA_PASSWORD",
)
SECRET_NAME = re.compile(r"SECRET|TOKEN|PASSWORD|KEY|DSN|_URL$")
FAKE_IDENTITY = "AGE-SECRET-KEY-1FAKEFAKEFAKE"
FAKE_RECIPIENT = "age1fakerecipient"


def keygen(fakes: Fakes) -> Fakes:
    """age-keygen as the real one answers: an identity, or its public half with -y."""
    return (
        fakes.commands("age-keygen")
        .rule("age-keygen -y", out=f"{FAKE_RECIPIENT}\\n")
        .rule("age-keygen", out=f"# public key: {FAKE_RECIPIENT}\\n{FAKE_IDENTITY}\\n")
    )


def make_env(out: Path, fakes: Fakes):
    return run_script(SCRIPT, str(out), "sanket.example.com", env=keygen(fakes).env)


@pytest.fixture
def made(tmp_path: Path, fakes: Fakes):
    out = tmp_path / ".env"
    result = make_env(out, fakes)
    assert result.returncode == 0, result.stderr
    return out, parse_env(out), result


def test_writes_every_required_key(made):
    _, env, _ = made
    assert REQUIRED <= env.keys()
    assert env["SANKET_DOMAIN"] == "sanket.example.com"
    for key in LONG_SECRETS:
        assert len(env[key]) >= 48, key
    assert len({env[k] for k in GENERATED}) == len(GENERATED), "secrets repeat"
    assert make_url(env["DATABASE_URL"]).username == "sanket_app"
    assert make_url(env["DATABASE_URL"]).password == env["SANKET_APP_DB_PASSWORD"]
    assert make_url(env["MIGRATION_DATABASE_URL"]).username == "postgres"
    assert make_url(env["MIGRATION_DATABASE_URL"]).password == env["POSTGRES_SUPERUSER_PASSWORD"]
    assert make_url(env["SCHEDULER_DATABASE_URL"]).username == "sanket_scheduler"
    assert make_url(env["PLATFORM_DATABASE_URL"]).username == "sanket_platform_read"
    assert make_url(env["ML_DATABASE_URL"]).username == "sanket_app"
    assert make_url(env["REDIS_URL"]).password == env["REDIS_PASSWORD"]


def test_every_compose_variable_is_written(made):
    _, env, _ = made
    text = (ORACLE_PATH / "compose.yml").read_text(encoding="utf-8")
    code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
    used = set(re.findall(r"\$\{([A-Z0-9_]+)\}", code))
    assert used - env.keys() == set()


def test_generated_secrets_pass_settings_validation(made):
    from app.config import Settings

    _, env, _ = made
    fields = Settings.model_fields
    values = {k.lower(): v for k, v in env.items() if k.lower() in fields and v}
    settings = Settings(
        _env_file=None,
        **{
            **values,
            "app_env": "production",
            "firebase_project_id": "p",
            "firebase_credentials_json": "{}",
        },
    )
    assert settings.is_production


def test_writes_side_files_for_the_backup_and_monitoring(made):
    # The backup key is an age identity: age reads passphrases only from a
    # terminal, and the nightly timer has none.
    out, env, _ = made
    identity = out.parent / "secrets" / "backup.agekey"
    assert Path(env["BACKUP_IDENTITY_FILE"]).name == "backup.agekey"
    assert FAKE_IDENTITY in identity.read_text(encoding="utf-8")
    recipient = out.parent / "secrets" / "backup.agekey.pub"
    assert recipient.read_text(encoding="utf-8").strip() == FAKE_RECIPIENT
    assert (out.parent / "secrets" / "metrics_token").read_text(encoding="utf-8").strip() == env[
        "METRICS_TOKEN"
    ]


def test_refuses_to_overwrite(made):
    out, _, _ = made
    before = out.read_bytes()
    again = run_script(SCRIPT, str(out), "sanket.example.com")
    assert again.returncode != 0
    assert "already exists" in again.stderr
    assert out.read_bytes() == before


def test_keeps_an_existing_backup_key(tmp_path, fakes):
    # Losing it would make every existing backup unreadable.
    (tmp_path / "secrets").mkdir()
    kept = "# public key: age1kept\nAGE-SECRET-KEY-1KEPT\n"
    (tmp_path / "secrets" / "backup.agekey").write_text(kept, encoding="utf-8")
    result = make_env(tmp_path / ".env", fakes)
    assert result.returncode == 0, result.stderr
    assert (tmp_path / "secrets" / "backup.agekey").read_text(encoding="utf-8") == kept
    generated = [c for c in fakes.calls() if c.strip() == "age-keygen"]
    assert generated == [], "generated a new key over the kept one"


def test_prints_names_not_values(made):
    _, env, result = made
    assert "JWT_SECRET" in result.stdout
    assert FAKE_IDENTITY not in result.stdout + result.stderr
    for key in GENERATED:
        assert env[key] not in result.stdout + result.stderr, key


def test_env_example_has_no_values():
    example = parse_env(ORACLE_PATH / "env.example")
    assert REQUIRED <= example.keys()
    for key, value in example.items():
        if SECRET_NAME.search(key):
            assert value == "", f"{key} has a value in env.example"
