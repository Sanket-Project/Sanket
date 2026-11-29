"""A forecast failure stops counting once newer data arrives (spec C §9)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

from app.services.persisted_forecasts import read_latest

pytestmark = pytest.mark.asyncio


async def _failed_job(db, tenant, *, revision_sql: str):
    await db.execute(
        text(
            "INSERT INTO forecast_refreshes (tenant_id, industry, horizon_weeks, status, error, input_revision, completed_at) "
            f"VALUES (:t, 'fashion', 12, 'failed', 'No sales history', {revision_sql}, now())"
        ),
        {"t": tenant},
    )


async def _inputs_changed(db, tenant, when_sql: str):
    await db.execute(
        text(
            "INSERT INTO forecast_input_changes (tenant_id, industry, changed_at) "
            f"VALUES (:t, 'fashion', {when_sql}) "
            "ON CONFLICT (tenant_id, industry) DO UPDATE SET changed_at = EXCLUDED.changed_at"
        ),
        {"t": tenant},
    )


async def test_a_failure_before_new_data_is_outdated(db_session, app_role_db, make_tenant) -> None:
    tenant = await make_tenant()
    await _inputs_changed(db_session, tenant, "now() - interval '2 hours'")
    await _failed_job(db_session, tenant, revision_sql="now() - interval '2 hours'")
    await _inputs_changed(db_session, tenant, "now()")
    await db_session.commit()

    latest = await read_latest(app_role_db, tenant, "fashion", view="summary")
    assert latest["refresh"]["status"] == "failed"
    assert latest["refresh_outdated"] is True


async def test_a_failure_on_the_current_data_still_counts(db_session, app_role_db, make_tenant) -> None:
    tenant = await make_tenant()
    await _inputs_changed(db_session, tenant, "now() - interval '1 hour'")
    await _failed_job(db_session, tenant, revision_sql="(SELECT changed_at FROM forecast_input_changes WHERE tenant_id = :t)")
    await db_session.commit()

    latest = await read_latest(app_role_db, tenant, "fashion", view="summary")
    assert latest["refresh_outdated"] is False
