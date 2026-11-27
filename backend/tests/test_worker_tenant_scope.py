"""Scheduler discovery never turns into an unscoped customer-data session."""
import uuid
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock

import pytest

from app.core.database import Database
from app.services import webhooks
from app.services.integrations.shopify_poller import ShopifySalesPoller
from app.workers import whatsapp_digest


class ScopedDatabase:
    def __init__(self):
        self.tenant_id = uuid.uuid4()
        self.discoveries = []
        self.scopes = []

    async def worker_tenant_ids(self, purpose):
        self.discoveries.append(purpose)
        return [self.tenant_id]

    @asynccontextmanager
    async def session(self, tenant_id):
        self.scopes.append(tenant_id)
        session = AsyncMock()
        session.scalar.return_value = SimpleNamespace(settings={})
        session.scalars.return_value = Mock(all=lambda: [])
        yield session

    def session_no_rls(self):
        raise AssertionError("Background work must scope every customer read")


async def test_whatsapp_discovers_then_reads_tenant_settings_in_scope():
    db = ScopedDatabase()
    assert await whatsapp_digest.tick(db, SimpleNamespace()) == 0
    assert db.discoveries == ["whatsapp"]
    assert db.scopes == [str(db.tenant_id)]


async def test_shopify_discovers_then_reads_connections_in_scope():
    db = ScopedDatabase()
    poller = ShopifySalesPoller(db)
    assert await poller.run_once() == 0
    assert db.discoveries == ["shopify"]
    assert db.scopes == [str(db.tenant_id)]


async def test_webhook_retry_scopes_every_tenant(monkeypatch):
    db = ScopedDatabase()
    tick = AsyncMock(return_value=3)
    monkeypatch.setattr(webhooks, "retry_worker_tick", tick)
    assert await webhooks.retry_all_tenants(db) == 3
    assert db.discoveries == ["webhook_retry"]
    assert db.scopes == [str(db.tenant_id)]


async def test_scheduler_refuses_privileged_or_customer_reading_connection():
    db = object.__new__(Database)
    db._settings = SimpleNamespace(is_production=True)
    db._scheduler_engine = MagicMock()
    conn = AsyncMock()
    conn.execute.return_value = Mock()
    conn.execute.return_value.first.return_value = (True, False, False, False)
    conn.execute.return_value.scalars.return_value = []
    db._scheduler_engine.begin.return_value.__aenter__.return_value = conn
    with pytest.raises(RuntimeError, match="scheduler"):
        await db.worker_tenant_ids("shopify")


async def test_old_queued_hybrid_is_failed_before_any_forecast_compute(monkeypatch):
    from app.config import get_settings
    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:9")
    get_settings.cache_clear()
    try:
        from app.workers import forecast_worker
        tenant = uuid.uuid4()
        run_id = uuid.uuid4()
        db = ScopedDatabase()
        db.session = MagicMock()
        session = AsyncMock()
        db.session.return_value.__aenter__.return_value = session
        compute = AsyncMock(side_effect=AssertionError("Unvalidated scenario must not compute"))
        monkeypatch.setattr(forecast_worker, "execute_hybrid_run", compute)
        result = await forecast_worker.run_hybrid_forecast(
            {"db": db, "http": None, "realtime": None}, str(run_id), str(tenant),
            "fashion", {"include_alerts": True},
        )
        assert result == str(run_id)
        compute.assert_not_awaited()
        db.session.assert_called_once_with(str(tenant))
        params = session.execute.call_args.args[0].compile().params
        assert params["status"] == "failed"
        assert params["completed_at"] is not None
        assert "policy" in params["error"]
    finally:
        get_settings.cache_clear()
