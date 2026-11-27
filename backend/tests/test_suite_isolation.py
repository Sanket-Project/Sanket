"""The test process never inherits a developer's live connections from backend/.env."""

from app.config import get_settings


def test_suite_never_discovers_tenants_through_the_developer_scheduler_login():
    # backend/.env may hold a real discovery login for the local dev database.
    # Tests that need one build it against the test container themselves
    # (see test_rls_capabilities); everything else must fall back to the
    # container's own connection, never the developer's database.
    get_settings.cache_clear()
    try:
        # Reduce to a bool first so a failure can never print the credential.
        inherited = bool(getattr(get_settings(), "scheduler_database_url", None))
    finally:
        get_settings.cache_clear()
    assert not inherited, "test settings picked up SCHEDULER_DATABASE_URL from backend/.env"
