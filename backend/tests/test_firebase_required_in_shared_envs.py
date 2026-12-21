"""Shared environments must have a way to sign in (15 Dec remediation, deferred minor).

Dev-login exists only when APP_ENV=development, so a staging or production
server without Firebase would start and then refuse every sign-in. It must
refuse to start instead, saying why.
"""

import pytest

from app.config import Settings

STRONG = {
    "ops_health_token": "unit-ops-health-only",
    "metrics_enabled": True,
    "database_url": "postgresql+asyncpg://sanket_app:unit-strong-password@pooler:5432/sanket",
    "jwt_secret": "unit-jwt-secret-that-is-long-enough-for-production-use-0001",
    "ml_service_token": "unit-ml-service-token",
    "metrics_token": "unit-metrics-token",
    "integration_encryption_key": "unit-integration-encryption-key",
    "firebase_project_id": None,
    "firebase_credentials_path": None,
    "firebase_credentials_json": None,
}


def settings(app_env: str, **overrides) -> Settings:
    return Settings(_env_file=None, **{**STRONG, "app_env": app_env, **overrides})


@pytest.mark.parametrize("app_env", ["staging", "production"])
def test_shared_environments_refuse_to_start_without_firebase(app_env):
    with pytest.raises(ValueError, match=f"APP_ENV={app_env}") as refused:
        settings(app_env)
    assert "Firebase is not configured" in str(refused.value)


@pytest.mark.parametrize("app_env", ["staging", "production"])
def test_shared_environments_start_with_firebase(app_env):
    assert settings(app_env, firebase_project_id="unit-project").firebase_enabled


def test_development_starts_without_firebase():
    assert not settings("development").firebase_enabled
