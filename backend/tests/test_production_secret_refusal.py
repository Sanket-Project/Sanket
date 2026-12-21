"""Production refuses to start with the secrets that quietly ship as defaults."""

import pytest
from structlog.testing import capture_logs

from app.config import Settings

STRONG = {
    "ops_health_token": "unit-ops-health-only",
    "app_env": "production",
    # Pinned so an exported METRICS_ENABLED=false cannot hide the token check.
    "metrics_enabled": True,
    "database_url": "postgresql+asyncpg://sanket_app:unit-strong-password@pooler:5432/sanket",
    "jwt_secret": "unit-jwt-secret-that-is-long-enough-for-production-use-0001",
    "ml_service_token": "unit-ml-service-token",
    "metrics_token": "unit-metrics-token",
    "integration_encryption_key": "unit-integration-encryption-key",
    # Production also requires Firebase; satisfy it so only the secret under test fails.
    "firebase_project_id": "unit-project",
}


def production(**overrides) -> Settings:
    # _env_file=None: only the values given here, never a developer's backend/.env.
    return Settings(_env_file=None, **{**STRONG, **overrides})


def test_production_starts_with_dedicated_secrets():
    assert production().is_production


@pytest.mark.parametrize(
    ("override", "named"),
    [
        ({"database_url": "postgresql+asyncpg://sanket_app:changeme@pooler:5432/sanket"}, "changeme"),
        ({"metrics_token": None}, "METRICS_TOKEN"),
        ({"integration_encryption_key": None}, "INTEGRATION_ENCRYPTION_KEY"),
        ({"ml_service_token": None}, "ML_SERVICE_TOKEN"),
    ],
)
def test_production_refuses_each_weak_secret(override, named):
    with pytest.raises(ValueError, match="Refusing to start in production") as refused:
        production(**override)
    assert named in str(refused.value)


def test_development_only_warns_so_local_stacks_keep_working():
    with capture_logs() as logs:
        settings = Settings(_env_file=None, **{**STRONG, "app_env": "development", "metrics_token": None})
    assert not settings.is_production
    warnings = [entry for entry in logs if entry["event"] == "config.secrets.weak"]
    assert len(warnings) == 1
    assert warnings[0]["log_level"] == "warning"
    assert "METRICS_TOKEN" in warnings[0]["detail"]
