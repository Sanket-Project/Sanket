"""Partition maintenance covers usage_events; helpers are not public (remediation 2026-12-15, P2-3/P2-4).

usage_events was created with monthly partitions for 2025-2027 only and no
maintenance, so billing usage writes would fail from January 2028. The
partition helpers are SECURITY DEFINER functions owned by the superuser and
were executable by every role, with unbounded window arguments.
"""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

MONTHLY = "sanket_ensure_monthly_partitions(regclass,integer,integer,date)"
QUARTERLY = "sanket_ensure_quarterly_partitions(regclass,integer,integer)"
MAINTAIN = "sanket_maintain_partitions()"


async def _can_execute(db_session, role: str, function: str) -> bool:
    return await db_session.scalar(
        text("SELECT has_function_privilege(:role, :fn, 'EXECUTE')"),
        {"role": role, "fn": function},
    )


@pytest.mark.asyncio
async def test_maintenance_covers_usage_events(db_session):
    parents = (
        await db_session.scalars(text("SELECT parent FROM sanket_maintain_partitions()"))
    ).all()
    await db_session.rollback()

    assert "usage_events" in parents
    assert {
        "historical_sales",
        "forecast_results",
        "trend_signals",
        "location_forecast_results",
    } <= set(parents)


@pytest.mark.asyncio
@pytest.mark.parametrize("function", [MONTHLY, QUARTERLY])
async def test_partition_helpers_are_not_public(db_session, function):
    for role in ("sanket_app", "sanket_platform_read", "sanket_scheduler"):
        assert await _can_execute(db_session, role, function) is False, (role, function)


@pytest.mark.asyncio
async def test_only_the_app_role_runs_maintenance(db_session):
    assert await _can_execute(db_session, "sanket_app", MAINTAIN) is True
    assert await _can_execute(db_session, "sanket_platform_read", MAINTAIN) is False


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "call",
    [
        "SELECT sanket_ensure_monthly_partitions('usage_events'::regclass, 0, 1000)",
        "SELECT sanket_ensure_quarterly_partitions('historical_sales'::regclass, 500, 0)",
    ],
)
async def test_partition_window_is_bounded(db_session, call):
    with pytest.raises(DBAPIError):
        await db_session.execute(text(call))
    await db_session.rollback()
