"""Buying-sheet discovery stays narrow and scheduling stays independent."""
import ast
import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.config import Settings


def test_worker_defaults_and_interval_bounds():
    settings = Settings(_env_file=None, jwt_secret="x" * 32)
    assert settings.buying_sheet_send_worker_enabled is False
    assert settings.buying_sheet_send_tick_s == 900
    for interval in (59, 3601):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, jwt_secret="x" * 32, buying_sheet_send_tick_s=interval)


async def test_discovery_only_returns_enabled_buying_sheets(rls_engine, make_tenant):
    enabled, disabled = await make_tenant(), await make_tenant()
    async with rls_engine.begin() as conn:
        await conn.execute(text("UPDATE tenants SET settings=CAST(:settings AS jsonb) WHERE id=:id"),
                           {"id": enabled, "settings": json.dumps({"buying_sheet": {"send": {"enabled": True}}})})
    async with rls_engine.begin() as conn:
        await conn.execute(text("SET LOCAL ROLE sanket_scheduler"))
        found = (await conn.execute(text("SELECT * FROM sanket_worker_tenants('buying_sheet')"))).scalars().all()
        assert enabled in found
        assert disabled not in found
    async with rls_engine.begin() as conn:
        metadata = (await conn.execute(text("""SELECT pg_get_userbyid(proowner),prosecdef,proconfig,
            has_function_privilege('sanket_scheduler',oid,'EXECUTE'),
            has_function_privilege('sanket_app',oid,'EXECUTE')
            FROM pg_proc WHERE oid='sanket_worker_tenants(text)'::regprocedure"""))).one()
        assert metadata[0:2] == ("sanket_identity_lookup", True)
        assert "row_security=on" in metadata[2]
        assert metadata[3:] == (True, False)
    async def read_settings():
        async with rls_engine.begin() as conn:
            await conn.execute(text("SET LOCAL ROLE sanket_scheduler"))
            await conn.execute(text("SELECT settings FROM tenants"))
    with pytest.raises(DBAPIError):
        await read_settings()


@pytest.mark.parametrize(("enabled", "expected"), [(False, 0), (True, 2)])
async def test_leader_uses_own_cadence_and_survives_send_failure(monkeypatch, enabled, expected):
    # Execute the actual nested loop with inert dependencies and a controlled clock.
    tree = ast.parse(Path("app/main.py").read_text(encoding="utf-8"))
    node = next(n for n in ast.walk(tree) if isinstance(n, ast.AsyncFunctionDef) and n.name == "_run_singletons")
    from app import workers
    from app.services import webhooks
    from app.workers import whatsapp_digest
    retry = AsyncMock()
    whatsapp = AsyncMock()
    send = AsyncMock(side_effect=RuntimeError("transport unavailable"))
    monkeypatch.setattr(webhooks, "retry_all_tenants", retry)
    monkeypatch.setattr(whatsapp_digest, "tick", whatsapp)
    worker = SimpleNamespace(tick=send)
    monkeypatch.setitem(sys.modules, "app.workers.buying_sheet_send", worker)
    monkeypatch.setattr(workers, "buying_sheet_send", worker, raising=False)
    clock = SimpleNamespace(value=10000)
    pruned_for: list[int] = []

    async def prune(_db, *, days, last_tick, now):
        # The fleet API metrics prune shares this loop; inert here, it records its window.
        pruned_for.append(days)
        return now


    async def sleep(_):
        clock.value += 30
        if clock.value > 10090:
            raise asyncio.CancelledError

    settings = SimpleNamespace(signal_pipeline_enabled=False, shopify_poll_enabled=False,
        scheduler_database_url=None,
        webhook_retry_worker_enabled=True, webhook_retry_interval_s=30,
        whatsapp_digest_worker_enabled=True, whatsapp_digest_tick_s=900,
        buying_sheet_send_worker_enabled=enabled, buying_sheet_send_tick_s=60,
        platform_api_metrics_retention_days=14)
    namespace = {"asyncio": SimpleNamespace(sleep=sleep, get_running_loop=lambda: SimpleNamespace(time=lambda: clock.value)),
        "settings": settings, "db": object(), "fastapi_app": SimpleNamespace(state=SimpleNamespace(http=None)),
        "signal_pipeline": SimpleNamespace(stop=AsyncMock()), "shopify_poller": SimpleNamespace(stop=AsyncMock()),
        "log": SimpleNamespace(info=lambda *a, **k: None, error=lambda *a, **k: None),
        "maybe_prune": prune}
    exec(compile(ast.Module(body=[node], type_ignores=[]), "app/main.py", "exec"), namespace)  # noqa: S102 - execute the repository loop with inert dependencies
    with pytest.raises(asyncio.CancelledError):
        await namespace["_run_singletons"]()
    assert send.await_count == expected
    assert whatsapp.await_count == 1
    assert retry.await_count == 4
    assert pruned_for
    assert set(pruned_for) == {14}
