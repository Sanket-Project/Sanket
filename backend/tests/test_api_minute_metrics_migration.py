"""Migration 0046: the app writes minute metrics but cannot read them back (spec §11.2)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

ROW = (
    "INSERT INTO platform_api_minute_metrics "
    "(minute, instance_id, route_group, requests, errors_4xx, errors_5xx, latency_buckets) "
    "VALUES ({minute}, :instance, :group, 5, 1, 0, ARRAY[1,1,1,1,1,0,0,0,0])"
)


async def test_app_role_inserts_but_cannot_read(app_role_db):
    instance = f"test-{uuid.uuid4().hex[:8]}"
    async with app_role_db.session() as session:
        await session.execute(text(ROW.format(minute="now()")), {"instance": instance, "group": "forecasts"})
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app_role_db.session() as session:
            await session.execute(text("SELECT 1 FROM platform_api_minute_metrics"))


async def test_route_group_cannot_carry_a_path(app_role_db):
    with pytest.raises(DBAPIError, match="route_group_check"):
        async with app_role_db.session() as session:
            await session.execute(
                text(ROW.format(minute="now()")), {"instance": "x", "group": "tenants/123/skus"}
            )


async def test_prune_deletes_only_old_minutes(app_role_db, db_session):
    instance = f"prune-{uuid.uuid4().hex[:8]}"
    async with app_role_db.session() as session:
        await session.execute(
            text(ROW.format(minute="'2020-01-01T00:00:00Z'")), {"instance": instance, "group": "health"}
        )
        await session.execute(text(ROW.format(minute="now()")), {"instance": instance, "group": "health"})
    async with app_role_db.session() as session:
        deleted = await session.scalar(text("SELECT sanket_platform_prune_api_metrics(14)"))
    assert deleted >= 1
    remaining = await db_session.scalar(
        text("SELECT count(*) FROM platform_api_minute_metrics WHERE instance_id = :i"), {"i": instance}
    )
    assert remaining == 1


async def test_prune_retention_is_bounded(app_role_db):
    with pytest.raises(DBAPIError, match="retention"):
        async with app_role_db.session() as session:
            await session.scalar(text("SELECT sanket_platform_prune_api_metrics(0)"))
