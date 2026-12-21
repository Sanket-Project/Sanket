"""Migration 0045: error codes cannot hold free text; integration status changes are dated."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.models.enums import IndustryCode
from app.models.integration import IntegrationConnection
from app.models.trend import HybridForecastRun


async def _connection(db_session, tenant_id) -> IntegrationConnection:
    connection = IntegrationConnection(
        tenant_id=tenant_id, provider="csv_upload", status="connected", target_industry=IndustryCode.fashion
    )
    db_session.add(connection)
    await db_session.commit()
    return connection


@pytest.mark.parametrize("table", ["forecast_runs", "hybrid_forecast_runs", "integration_connections"])
async def test_error_code_column_rejects_free_text(db_session, table):
    rows = (await db_session.execute(text(
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = :name"
    ), {"name": f"{table}_error_code_format"})).scalars().all()
    assert rows == ["CHECK ((error_code ~ '^[a-z][a-z0-9_]{0,39}$'::text))"]


async def test_integration_error_code_accepts_a_code_and_rejects_a_message(db_session, make_tenant):
    connection = await _connection(db_session, await make_tenant())
    await db_session.execute(
        text("UPDATE integration_connections SET error_code = 'auth_failed' WHERE id = :id"), {"id": connection.id}
    )
    await db_session.commit()
    with pytest.raises(IntegrityError):
        await db_session.execute(text(
            "UPDATE integration_connections SET error_code = 'Token for shop x expired' WHERE id = :id"
        ), {"id": connection.id})
    await db_session.rollback()


async def test_status_changed_at_moves_only_when_status_changes(db_session, make_tenant):
    connection = await _connection(db_session, await make_tenant())
    query = text("SELECT status_changed_at FROM integration_connections WHERE id = :id")
    before = await db_session.scalar(query, {"id": connection.id})
    await db_session.execute(
        text("UPDATE integration_connections SET last_sync_status = 'ok' WHERE id = :id"), {"id": connection.id}
    )
    await db_session.commit()
    same = await db_session.scalar(query, {"id": connection.id})
    await db_session.execute(
        text("UPDATE integration_connections SET status = 'error' WHERE id = :id"), {"id": connection.id}
    )
    await db_session.commit()
    after = await db_session.scalar(query, {"id": connection.id})
    assert same == before
    assert after > before


async def test_hybrid_runs_default_to_customer_and_reject_unknown_sources(db_session, make_tenant):
    run = HybridForecastRun(
        tenant_id=await make_tenant(), industry=IndustryCode.fashion, horizon_weeks=12, status="pending"
    )
    db_session.add(run)
    await db_session.commit()
    source = await db_session.scalar(
        text("SELECT trigger_source FROM hybrid_forecast_runs WHERE id = :id"), {"id": run.id}
    )
    assert source == "customer"
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text("UPDATE hybrid_forecast_runs SET trigger_source = 'somebody' WHERE id = :id"), {"id": run.id}
        )
    await db_session.rollback()


async def test_invites_gain_a_display_name(db_session):
    column = await db_session.scalar(text(
        "SELECT data_type FROM information_schema.columns "
        "WHERE table_name = 'invites' AND column_name = 'invitee_name'"
    ))
    assert column == "text"
