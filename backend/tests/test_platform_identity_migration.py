"""Migration 0044: workspace kinds, platform roles, platform audit, support sessions."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.platform_fixtures import operator_tenant  # noqa: F401


async def test_new_workspaces_are_customers_and_sandbox_is_backfilled(db_session, make_tenant):
    tenant_id = await make_tenant()
    kind = await db_session.scalar(text("SELECT account_kind::text FROM tenants WHERE id = :t"), {"t": tenant_id})
    assert kind == "customer"
    sandbox = await db_session.scalar(text("SELECT account_kind::text FROM tenants WHERE slug = 'sandbox'"))
    assert sandbox == "sandbox"


async def test_only_one_operator_workspace_can_exist(db_session, operator_tenant):
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind) "
                "VALUES (:id, :slug, 'Second operator', 'enterprise', 'active', 'fashion', 'operator')"
            ),
            {"id": uuid.uuid4(), "slug": f"second-operator-{uuid.uuid4().hex[:8]}"},
        )
    await db_session.rollback()


async def test_app_role_cannot_change_its_workspace_kind(app_role_db, make_tenant):
    tenant_id = await make_tenant()
    with pytest.raises(DBAPIError, match="platform CLI"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(
                text("UPDATE tenants SET account_kind = 'internal' WHERE id = :t"), {"t": tenant_id}
            )


async def test_app_role_cannot_create_an_operator_workspace(app_role_db):
    tenant_id = uuid.uuid4()
    with pytest.raises(DBAPIError, match="platform CLI"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(
                text(
                    "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind) "
                    "VALUES (:id, :slug, 'Forged', 'growth', 'active', 'fashion', 'operator')"
                ),
                {"id": tenant_id, "slug": f"forged-{tenant_id.hex[:8]}"},
            )
