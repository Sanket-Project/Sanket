"""Production never serves without a safe platform read role (spec §5.4)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.main import _check_platform_read


def _db(problems):
    return SimpleNamespace(platform_role_problems=AsyncMock(return_value=problems))


async def test_production_aborts_on_any_problem():
    with pytest.raises(RuntimeError, match="PLATFORM_DATABASE_URL"):
        await _check_platform_read(_db(["the role is a SUPERUSER"]), SimpleNamespace(is_production=True))


async def test_production_starts_with_a_safe_role():
    assert await _check_platform_read(_db([]), SimpleNamespace(is_production=True)) == []


async def test_development_keeps_running_and_reports_the_problem():
    problems = await _check_platform_read(
        _db(["PLATFORM_DATABASE_URL is not configured"]), SimpleNamespace(is_production=False)
    )
    assert problems == ["PLATFORM_DATABASE_URL is not configured"]


async def test_lifespan_records_the_problems_on_app_state(setup_schema, monkeypatch):
    from app.config import get_settings
    from app.main import create_app

    # A developer's backend/.env may set the URL; this test is about it being unset.
    monkeypatch.setenv("PLATFORM_DATABASE_URL", "")
    get_settings.cache_clear()
    try:
        app = create_app()
        async with app.router.lifespan_context(app):
            assert app.state.platform_read_problems == ["PLATFORM_DATABASE_URL is not configured"]
    finally:
        get_settings.cache_clear()
