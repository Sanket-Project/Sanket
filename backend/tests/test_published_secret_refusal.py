"""Secrets that were published must never run a shared environment (audit P0-1).

``backups/backend.env.before-timeout`` sat on the public ``origin/main`` from
2026-10-28 (da40ebb) with the JWT secret, ML service token and two
payment-provider secrets. They were rotated or retired on 2026-12-15; the
payment provider was removed the same day, but its two fingerprints stay so
the leaked values cannot be reused in another setting. Config keeps
only SHA-256 fingerprints of the published values, never the values, and
refuses any secret setting that matches one, whichever setting it sits in.
"""

import hashlib

import pytest
from structlog.testing import capture_logs

from app import config
from app.config import Settings

# Fingerprints of the four published values, pinned so the list cannot be
# emptied or edited without this test noticing.
PUBLISHED = {
    "742e38577871f5cf05bf5b2811482649914af8bea0189162cb82dd42d37d68f9",  # JWT_SECRET
    "1aa777640a613d7d27226b8b60fc8d05c5e1749bb5d051d6ce480f3972cb57a3",  # ML_SERVICE_TOKEN
    "db776e9ca65894fc84f7fbd966709c654c095eaa4062a8a62b1fb91cc589cf63",  # former payment key secret
    "31afd13fa963985c53ac8308badf22f59a697cbea353e607027de39cff777e32",  # former payment webhook secret
}

STRONG = {
    "ops_health_token": "unit-ops-health-only",
    "metrics_enabled": True,
    "database_url": "postgresql+asyncpg://sanket_app:unit-strong-password@pooler:5432/sanket",
    "jwt_secret": "unit-jwt-secret-that-is-long-enough-for-production-use-0001",
    "ml_service_token": "unit-ml-service-token",
    "metrics_token": "unit-metrics-token",
    "integration_encryption_key": "unit-integration-encryption-key",
    "firebase_project_id": "unit-project",
}

# Stands in for a published value: long enough to be a valid JWT secret.
STAND_IN = "unit-stand-in-for-a-published-secret-0000000000"


@pytest.fixture
def stand_in_published(monkeypatch):
    fingerprint = hashlib.sha256(STAND_IN.encode()).hexdigest()
    monkeypatch.setattr(config, "_PUBLISHED_SECRET_SHA256", frozenset({fingerprint}))


def settings(app_env: str, **overrides) -> Settings:
    return Settings(_env_file=None, **{**STRONG, "app_env": app_env, **overrides})


def test_the_published_fingerprints_are_all_refused():
    assert frozenset(PUBLISHED) <= config._PUBLISHED_SECRET_SHA256


@pytest.mark.parametrize("app_env", ["staging", "production"])
@pytest.mark.parametrize(
    "field",
    [
        "jwt_secret",
        "ml_service_token",
        "integration_encryption_key",
        "metrics_token",
    ],
)
def test_shared_environments_refuse_a_published_secret(stand_in_published, app_env, field):
    with pytest.raises(ValueError, match="published") as refused:
        settings(app_env, **{field: STAND_IN})

    assert field.upper() in str(refused.value)
    assert STAND_IN not in str(refused.value)


def test_development_warns_without_naming_the_value(stand_in_published):
    with capture_logs() as logs:
        dev = settings("development", ml_service_token=STAND_IN)

    assert not dev.is_production
    warnings = [e for e in logs if e["event"] == "config.secrets.published"]
    assert len(warnings) == 1
    assert warnings[0]["log_level"] == "warning"
    assert "ML_SERVICE_TOKEN" in warnings[0]["fields"]
    assert STAND_IN not in str(warnings[0])


def test_fresh_secrets_start_everywhere(stand_in_published):
    for app_env in ("development", "staging", "production"):
        assert settings(app_env).app_env == app_env


def test_a_refusal_never_echoes_the_settings_it_was_given():
    """Pydantic's error text includes the input; a startup crash would log secrets."""
    # Pydantic shortens the echoed input from the middle, so the secret goes
    # last, where it would otherwise survive the cut.
    given = {**STRONG, "app_env": "production", "metrics_token": None}
    given.pop("ml_service_token")
    given["ml_service_token"] = "unit-distinctive-ml-token"

    with pytest.raises(ValueError, match="Refusing to start") as refused:
        Settings(_env_file=None, **given)

    # Even a fragment of a secret is a leak.
    assert "distinctive" not in str(refused.value)
    assert "input_value" not in str(refused.value)
