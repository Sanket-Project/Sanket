"""Legacy queued requests must terminate without rewriting completed audit rows."""
import uuid

import pytest

from app.config import get_settings
from app.models.enums import IndustryCode
from app.models.trend import HybridForecastRun


@pytest.mark.parametrize(("initial", "expected"), [("pending", "failed"), ("completed", "completed")])
async def test_legacy_queue_policy_preserves_terminal_audit_rows(monkeypatch, app_role_db, make_tenant, initial, expected):
    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:9")
    get_settings.cache_clear()
    try:
        from app.workers.forecast_worker import run_hybrid_forecast
        tenant = await make_tenant()
        run_id = uuid.uuid4()
        async with app_role_db.session(str(tenant)) as session:
            session.add(HybridForecastRun(
                id=run_id, tenant_id=tenant, industry=IndustryCode.fashion,
                horizon_weeks=4, status=initial, request_params={"include_alerts": True},
            ))
        await run_hybrid_forecast(
            {"db": app_role_db, "http": None, "realtime": None},
            str(run_id), str(tenant), "fashion", {"include_alerts": True},
        )
        async with app_role_db.session(str(tenant)) as session:
            row = await session.get(HybridForecastRun, run_id)
            assert row.status == expected
            if expected == "failed":
                assert row.completed_at is not None
                assert "policy" in row.error
    finally:
        get_settings.cache_clear()
