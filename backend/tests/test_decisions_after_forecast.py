from datetime import UTC, datetime

from sqlalchemy import select
from test_buying_sheet_loader import seed

from app.models.forecast import ForecastRun
from app.services import decision_builder
from app.services.persisted_forecasts import refresh_decisions_after_forecast


async def test_refresh_records_when_decisions_ran(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, now=now)
    await refresh_decisions_after_forecast(app_role_db, str(tenant), "fashion")
    async with app_role_db.session(str(tenant)) as session:
        run = await session.scalar(select(ForecastRun).where(ForecastRun.tenant_id == tenant))
        assert datetime.fromisoformat(run.metrics["decisions_refreshed_at"]) >= now


async def test_a_failed_refresh_does_not_fail_the_forecast(app_role_db, make_tenant, monkeypatch):
    tenant = await make_tenant()

    async def boom(*args, **kwargs):
        raise RuntimeError("decisions failed")

    monkeypatch.setattr(decision_builder, "refresh", boom)
    await refresh_decisions_after_forecast(app_role_db, str(tenant), "fashion")
