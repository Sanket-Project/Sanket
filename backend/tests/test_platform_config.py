"""Platform console settings: MFA is mandatory in production."""

import pytest

from app.config import Settings
from tests.test_production_secret_refusal import STRONG


def production(**overrides) -> Settings:
    return Settings(_env_file=None, **{**STRONG, **overrides})


def development(**overrides) -> Settings:
    # Same complete base as production, so only the field under test can fail.
    return Settings(_env_file=None, **{**STRONG, "app_env": "development", **overrides})


def test_platform_defaults():
    settings = development()
    assert settings.platform_operator_tenant_slug == "sanket-platform"
    assert settings.platform_database_url is None
    assert settings.platform_support_session_max_minutes == 120
    assert settings.platform_api_metrics_retention_days == 14
    assert settings.platform_mfa_required is False


def test_production_requires_mfa_when_unset():
    assert production().platform_mfa_required is True


def test_production_refuses_disabling_mfa():
    with pytest.raises(ValueError, match="PLATFORM_ADMIN_REQUIRE_MFA"):
        production(platform_admin_require_mfa=False)


def test_development_may_opt_in_to_mfa():
    assert development(platform_admin_require_mfa=True).platform_mfa_required is True


@pytest.mark.parametrize("minutes", [0, 121])
def test_support_session_cap_is_bounded(minutes):
    with pytest.raises(ValueError, match="platform_support_session_max_minutes"):
        development(platform_support_session_max_minutes=minutes)


def test_env_example_loads_as_settings():
    """A developer who copies .env.example to .env must still be able to start."""
    from pathlib import Path

    example = Path(__file__).resolve().parents[1] / ".env.example"
    settings = Settings(_env_file=example, jwt_secret=STRONG["jwt_secret"])
    assert settings.platform_operator_tenant_slug == "sanket-platform"
    assert settings.platform_admin_require_mfa is None


@pytest.mark.parametrize("days", [0, 91])
def test_metrics_retention_is_bounded(days):
    with pytest.raises(ValueError, match="platform_api_metrics_retention_days"):
        development(platform_api_metrics_retention_days=days)


def test_staging_guard_and_independent_production_secrets():
    assert production(app_env="staging").platform_mfa_required
    with pytest.raises(ValueError, match="known-weak development value"):
        production(
            app_env="staging",
            jwt_secret="dev-secret-please-rotate-in-prod-min-32-chars",  # noqa: S106
        )
    for key in ["ml_service_token", "integration_encryption_key", "ops_health_token"]:
        with pytest.raises(ValueError, match="weak secrets"):
            production(**{key: STRONG["jwt_secret"] if key != "ops_health_token" else None})
