"""Writer capability functions: they re-check the operator on every call (spec §6.1)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.platform_fixtures import make_operator, operator_tenant  # noqa: F401


async def _principal(app_role_db, user_id, tenant_id):
    async with app_role_db.session() as session:
        return (await session.execute(
            text("SELECT * FROM sanket_platform_principal(:u, :t)"), {"u": user_id, "t": tenant_id}
        )).mappings().first()


async def test_principal_resolves_an_active_operator(app_role_db, make_operator, operator_tenant):
    user_id, email = await make_operator("super_admin")
    row = await _principal(app_role_db, user_id, operator_tenant)
    assert row["platform_role"] == "super_admin"
    assert row["email"] == email
    assert row["tenant_id"] == operator_tenant


async def test_principal_is_empty_for_inactive_roles_and_wrong_tenants(
    app_role_db, make_operator, operator_tenant, make_tenant
):
    inactive, _ = await make_operator("admin", active=False)
    assert await _principal(app_role_db, inactive, operator_tenant) is None
    no_role, _ = await make_operator(None)
    assert await _principal(app_role_db, no_role, operator_tenant) is None
    active, _ = await make_operator("admin")
    assert await _principal(app_role_db, active, await make_tenant()) is None


async def test_principal_is_empty_while_the_operator_workspace_is_suspended(
    rls_engine, make_operator, operator_tenant
):
    user_id, _ = await make_operator("admin")
    async with rls_engine.connect() as conn:
        transaction = await conn.begin()
        await conn.execute(text("UPDATE tenants SET status = 'suspended' WHERE id = :t"), {"t": operator_tenant})
        await conn.execute(text("SET LOCAL ROLE sanket_app"))
        row = (await conn.execute(
            text("SELECT * FROM sanket_platform_principal(:u, :t)"), {"u": user_id, "t": operator_tenant}
        )).first()
        await transaction.rollback()
    assert row is None


async def test_record_event_fills_the_actor_from_the_database(app_role_db, db_session, make_operator):
    user_id, email = await make_operator("admin")
    async with app_role_db.session() as session:
        event_id = await session.scalar(text(
            "SELECT sanket_platform_record_event(:a, 'platform.test.recorded', 'test', NULL, NULL, "
            "'success', '{}'::jsonb, NULL, NULL, NULL)"), {"a": user_id})
    row = (await db_session.execute(
        text("SELECT actor_email::text, actor_role, outcome FROM platform_audit_events WHERE id = :id"),
        {"id": event_id},
    )).one()
    assert tuple(row) == (email, "admin", "success")


async def test_record_event_refuses_a_success_by_a_non_operator(app_role_db):
    with pytest.raises(DBAPIError, match="not an active platform admin"):
        async with app_role_db.session() as session:
            await session.scalar(text(
                "SELECT sanket_platform_record_event(:a, 'platform.test.forged', 'test', NULL, NULL, "
                "'success', '{}'::jsonb, NULL, NULL, NULL)"), {"a": uuid.uuid4()})


async def test_record_event_accepts_a_denied_attempt_by_anyone(app_role_db):
    async with app_role_db.session() as session:
        event_id = await session.scalar(text(
            "SELECT sanket_platform_record_event(:a, 'platform.access.denied', 'console', '/api/v1/admin/me', "
            "NULL, 'denied', '{}'::jsonb, NULL, NULL, NULL)"), {"a": uuid.uuid4()})
    assert event_id is not None


async def test_support_session_open_check_and_end(app_role_db, make_operator, make_tenant):
    user_id, _ = await make_operator("support")
    tenant_id = await make_tenant()
    async with app_role_db.session() as session:
        opened = (await session.execute(text(
            "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Customer asked about a failed import', 30)"
        ), {"a": user_id, "t": tenant_id})).mappings().one()
    async with app_role_db.session() as session:
        active = (await session.execute(text(
            "SELECT * FROM sanket_platform_support_session_active(:a, :t)"), {"a": user_id, "t": tenant_id}
        )).mappings().one()
        assert active["session_id"] == opened["session_id"]
        ended = (await session.execute(
            text("SELECT * FROM sanket_platform_end_support_session(:a, :s)"),
            {"a": user_id, "s": opened["session_id"]},
        )).one()
        assert ended.tenant_id == tenant_id
        assert ended.ended_at is not None
    async with app_role_db.session() as session:
        assert (await session.execute(text(
            "SELECT * FROM sanket_platform_support_session_active(:a, :t)"), {"a": user_id, "t": tenant_id}
        )).first() is None


async def test_another_operator_cannot_end_a_session_but_a_super_admin_can(
    app_role_db, make_operator, make_tenant
):
    owner, _ = await make_operator("support")
    other, _ = await make_operator("admin")
    boss, _ = await make_operator("super_admin")
    tenant_id = await make_tenant()
    async with app_role_db.session() as session:
        opened = (await session.execute(text(
            "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Checking a stale forecast job', 15)"
        ), {"a": owner, "t": tenant_id})).mappings().one()
    with pytest.raises(DBAPIError, match="support session not found"):
        async with app_role_db.session() as session:
            await session.execute(text("SELECT * FROM sanket_platform_end_support_session(:a, :s)"),
                                  {"a": other, "s": opened["session_id"]})
    async with app_role_db.session() as session:
        ended = (await session.execute(
            text("SELECT * FROM sanket_platform_end_support_session(:a, :s)"),
            {"a": boss, "s": opened["session_id"]},
        )).one()
        assert ended.tenant_id == tenant_id


@pytest.mark.parametrize("minutes", [0, 121])
async def test_support_session_duration_is_bounded(app_role_db, make_operator, make_tenant, minutes):
    user_id, _ = await make_operator("support")
    tenant_id = await make_tenant()
    with pytest.raises(DBAPIError, match="duration"):
        async with app_role_db.session() as session:
            await session.execute(text(
                "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Reason long enough here', :m)"
            ), {"a": user_id, "t": tenant_id, "m": minutes})


async def test_support_session_cannot_target_the_operator_workspace(app_role_db, make_operator, operator_tenant):
    user_id, _ = await make_operator("super_admin")
    with pytest.raises(DBAPIError, match="workspace not found"):
        async with app_role_db.session() as session:
            await session.execute(text(
                "SELECT * FROM sanket_platform_open_support_session(:a, :t, 'Reason long enough here', 10)"
            ), {"a": user_id, "t": operator_tenant})


async def test_app_role_cannot_call_the_internal_role_helper(app_role_db):
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app_role_db.session() as session:
            await session.scalar(text("SELECT sanket_platform_actor_role(:a)"), {"a": uuid.uuid4()})


async def test_platform_roles_have_exact_attributes(db_session):
    rows = (await db_session.execute(text(
        "SELECT rolname, rolsuper, rolbypassrls, rolcanlogin, rolinherit FROM pg_roles "
        "WHERE rolname IN ('sanket_platform_reader', 'sanket_platform_writer', 'sanket_platform_read') "
        "ORDER BY rolname"
    ))).all()
    assert [tuple(r) for r in rows] == [
        ("sanket_platform_read", False, False, True, False),
        ("sanket_platform_reader", False, False, False, False),
        ("sanket_platform_writer", False, False, False, False),
    ]
