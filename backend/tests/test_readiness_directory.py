import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

from sqlalchemy import text

from app.services.admin import health, platform_read, tenants
from tests.test_platform_read_wrapper import _principal, _request


async def test_only_least_recently_used_result_is_evicted(monkeypatch):
    platform_read.clear_cache()
    monkeypatch.setattr(platform_read, "_CACHE_MAX", 2)
    read = AsyncMock(return_value=[])
    monkeypatch.setattr(platform_read, "execute_read_only", read)
    request = _request(SimpleNamespace(platform_engine=object()), [])
    for term in ["first", "second", "first", "third", "first"]:
        await platform_read.call(request, _principal(), "search", query=term)
    assert read.await_count == 3
    platform_read.clear_cache()


async def test_directory_pressure_and_metric_windows(monkeypatch):
    current = peak = 0
    windows = []

    async def capture(*args, **kwargs):
        nonlocal current, peak
        current += 1
        peak = max(current, peak)
        await asyncio.sleep(0)
        current -= 1
        if "from_at" in kwargs:
            windows.append(kwargs["from_at"])
        return platform_read.PlatformResult([], datetime.now(UTC))

    monkeypatch.setattr(platform_read, "call", capture)
    await tenants.load_directory(None, _principal(), now=datetime.now(UTC))
    await health.api_metrics(None, _principal(), "1h")
    assert peak == 2
    assert windows[0].second == windows[0].microsecond == 0


async def test_directory_sql_and_indexes(db_session):
    for function in ["search", "users", "usage", "tenant_stats"]:
        source = await db_session.scalar(
            text("SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname=:name"),
            {"name": "sanket_platform_" + function},
        )
        assert "pg_temp" in source
        assert "strpos" not in source
        if function in ("usage", "tenant_stats"):
            assert "GROUP BY" in source
        else:
            assert "ILIKE" in source
    await db_session.execute(text("SET LOCAL enable_seqscan = off"))
    plan = await db_session.scalars(
        text(
            "EXPLAIN SELECT id FROM users WHERE email::text ILIKE '%abcde%' OR full_name ILIKE '%abcde%'"
        )
    )
    explain = " ".join(plan)
    assert "idx_users_email" in explain
    assert "idx_user_name_trgm" in explain


async def test_only_filesystem_heads_are_cached(app_role_db, monkeypatch):
    from alembic.script import ScriptDirectory

    calls = []
    original = ScriptDirectory.get_heads

    def heads(script):
        calls.append(1)
        return original(script)

    monkeypatch.setattr(ScriptDirectory, "get_heads", heads)
    assert await app_role_db.check_migration_version()
    assert await app_role_db.check_migration_version()
    assert len(calls) == 1
