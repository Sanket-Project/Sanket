import asyncio
from contextlib import nullcontext
from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select, text
from test_buying_sheet_loader import seed

from app.models.forecast import ForecastRun
from app.services import decision_builder
from app.services.persisted_forecasts import (
    execute_baseline_refresh,
    refresh_decisions_after_forecast,
    request_refresh,
)
from tests.test_location_forecast_split import _forecast, _sku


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
    calls = []

    async def boom(*args, **kwargs):
        calls.append(kwargs)
        raise RuntimeError("decisions failed")

    monkeypatch.setattr(decision_builder, "refresh", boom)
    await refresh_decisions_after_forecast(app_role_db, str(tenant), "fashion")
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("failure", "outcome"),
    [
        (RuntimeError("decisions failed"), nullcontext()),
        # A cancelled worker is not swallowed, but the forecast it finished stays finished.
        (asyncio.CancelledError(), pytest.raises(asyncio.CancelledError)),
    ],
    ids=["error", "cancelled"],
)
async def test_a_failed_advice_step_does_not_fail_the_job(
    app_role_db, db_session, make_tenant, monkeypatch, failure, outcome
):
    tenant = await make_tenant()
    queued = await request_refresh(app_role_db, AsyncMock(), tenant, "fashion", horizon=8)
    refresh_id = queued["refresh"]["id"]
    sku = await _sku(db_session, tenant)
    run = await _forecast(db_session, tenant, sku, completed=datetime.now(UTC), weekly_p50=4)
    await db_session.execute(
        text(
            "UPDATE forecast_runs SET metrics=metrics || "
            "jsonb_build_object('refresh_id',CAST(:f AS text)) WHERE id=:r"
        ),
        {"r": run, "f": str(refresh_id)},
    )
    await db_session.commit()
    calls = []

    async def boom(*args, **kwargs):
        calls.append(kwargs)
        raise failure

    monkeypatch.setattr(decision_builder, "refresh", boom)
    http = AsyncMock(side_effect=AssertionError("Recovery must not re-infer"))
    with outcome:
        await execute_baseline_refresh(
            {"db": app_role_db, "http": http}, str(refresh_id), str(tenant)
        )
    assert len(calls) == 1
    async with app_role_db.session(str(tenant)) as session:
        row = (
            await session.execute(
                text("SELECT status, error FROM forecast_refreshes WHERE id=:f"), {"f": refresh_id}
            )
        ).mappings().one()
        metrics = await session.scalar(text("SELECT metrics FROM forecast_runs WHERE id=:r"), {"r": run})
    assert row["status"] == "completed"
    assert row["error"] is None
    assert "location_split_error" not in metrics
    http.post.assert_not_called()
