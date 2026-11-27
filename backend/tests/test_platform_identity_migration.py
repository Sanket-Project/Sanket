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


from tests.platform_fixtures import make_operator  # noqa: E402,F401

PLATFORM_TABLES = ("platform_admins", "platform_audit_events", "support_access_sessions")


async def test_platform_role_requires_an_operator_workspace_user(db_session, make_tenant):
    tenant_id = await make_tenant()
    user_id = uuid.uuid4()
    await db_session.execute(
        text(
            "INSERT INTO users (id, tenant_id, email, full_name, role, active_industry, is_active) "
            "VALUES (:id, :t, :e, 'Customer', 'owner', 'fashion', TRUE)"
        ),
        {"id": user_id, "t": tenant_id, "e": f"c-{user_id.hex[:8]}@customer.test"},
    )
    await db_session.commit()
    with pytest.raises(DBAPIError, match="operator workspace"):
        await db_session.execute(
            text("INSERT INTO platform_admins (user_id, role) VALUES (:u, 'super_admin')"), {"u": user_id}
        )
    await db_session.rollback()


@pytest.mark.parametrize("table", PLATFORM_TABLES)
async def test_platform_tables_are_invisible_to_the_app_role(app_role_db, make_tenant, table):
    tenant_id = await make_tenant()
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(text(f"SELECT 1 FROM {table} LIMIT 1"))  # noqa: S608


async def test_platform_audit_events_are_append_only(db_session):
    event_id = await db_session.scalar(
        text(
            "INSERT INTO platform_audit_events (action, target_type, outcome) "
            "VALUES ('platform.test.append_only', 'test', 'success') RETURNING id"
        )
    )
    await db_session.execute(
        text("UPDATE platform_audit_events SET action = 'platform.test.changed' WHERE id = :id"), {"id": event_id}
    )
    await db_session.execute(text("DELETE FROM platform_audit_events WHERE id = :id"), {"id": event_id})
    await db_session.commit()
    action = await db_session.scalar(
        text("SELECT action FROM platform_audit_events WHERE id = :id"), {"id": event_id}
    )
    assert action == "platform.test.append_only"


async def test_platform_audit_action_must_be_a_platform_name(db_session):
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO platform_audit_events (action, target_type, outcome) "
                "VALUES ('user.login', 'x', 'success')"
            )
        )
    await db_session.rollback()


async def test_support_sessions_longer_than_two_hours_are_rejected(db_session, make_tenant, make_operator):
    tenant_id = await make_tenant()
    user_id, _ = await make_operator("support")
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO support_access_sessions (tenant_id, admin_user_id, reason, expires_at) "
                "VALUES (:t, :u, 'Investigating a failed import', now() + interval '3 hours')"
            ),
            {"t": tenant_id, "u": user_id},
        )
    await db_session.rollback()


async def test_support_session_reason_needs_ten_characters(db_session, make_tenant, make_operator):
    tenant_id = await make_tenant()
    user_id, _ = await make_operator("support")
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO support_access_sessions (tenant_id, admin_user_id, reason, expires_at) "
                "VALUES (:t, :u, 'short', now() + interval '1 hour')"
            ),
            {"t": tenant_id, "u": user_id},
        )
    await db_session.rollback()
