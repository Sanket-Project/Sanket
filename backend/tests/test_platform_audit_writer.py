"""Platform audit fails closed and mirrors into the customer's own audit log (spec §7.1)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from structlog.testing import capture_logs

from app.models.enums import IndustryCode
from app.services.admin.audit import PlatformActor, record_best_effort, record_tenant_mutation
from tests.platform_fixtures import make_operator, operator_tenant  # noqa: F401


async def test_mutation_writes_both_logs(app_role_db, db_session, make_operator, make_tenant):
    user_id, email = await make_operator("admin")
    tenant_id = await make_tenant()
    async with app_role_db.session(str(tenant_id)) as session:
        await record_tenant_mutation(
            session, actor=PlatformActor(user_id, email, "admin"), tenant_id=tenant_id,
            industry=IndustryCode.fashion, action="platform.tenant.update", entity_type="tenant",
            entity_id=str(tenant_id), reason="Correcting the display name", details={"field": "display_name"},
        )
    platform = await db_session.scalar(text(
        "SELECT count(*) FROM platform_audit_events WHERE tenant_id = :t AND action = 'platform.tenant.update'"
    ), {"t": tenant_id})
    tenant_row = (await db_session.execute(text(
        "SELECT user_id, new_value FROM audit_log WHERE tenant_id = :t AND action = 'platform.tenant.update'"
    ), {"t": tenant_id})).one()
    assert platform == 1
    assert tenant_row.user_id == user_id
    assert tenant_row.new_value["actor_email"] == email
    assert tenant_row.new_value["reason"] == "Correcting the display name"


async def test_failed_audit_rolls_the_action_back(app_role_db, db_session, make_tenant):
    tenant_id = await make_tenant()
    impostor = PlatformActor(uuid.uuid4(), "nobody@example.com", "super_admin")
    async def _attempt() -> None:
        async with app_role_db.session(str(tenant_id)) as session:
            await session.execute(
                text("UPDATE tenants SET display_name = 'Renamed by test' WHERE id = :t"), {"t": tenant_id}
            )
            await record_tenant_mutation(
                session, actor=impostor, tenant_id=tenant_id, industry=IndustryCode.fashion,
                action="platform.tenant.update", entity_type="tenant", entity_id=str(tenant_id),
                reason="This must not stick", details={},
            )

    with pytest.raises(DBAPIError, match="not an active platform admin"):
        await _attempt()
    name = await db_session.scalar(text("SELECT display_name FROM tenants WHERE id = :t"), {"t": tenant_id})
    mirrored = await db_session.scalar(text(
        "SELECT count(*) FROM audit_log WHERE tenant_id = :t AND action = 'platform.tenant.update'"
    ), {"t": tenant_id})
    assert name != "Renamed by test"
    assert mirrored == 0


async def test_best_effort_records_a_denied_attempt(app_role_db, db_session):
    actor = uuid.uuid4()
    await record_best_effort(app_role_db, actor_user_id=actor, action="platform.access.denied",
                             target_type="console", outcome="denied", target_id="/api/v1/admin/me")
    outcome = await db_session.scalar(
        text("SELECT outcome FROM platform_audit_events WHERE actor_user_id = :a"), {"a": actor}
    )
    assert outcome == "denied"


async def test_best_effort_never_raises(app_role_db):
    with capture_logs() as logs:
        await record_best_effort(app_role_db, actor_user_id=uuid.uuid4(), action="not a platform action",
                                 target_type="console", outcome="denied")
    assert any(entry["event"] == "platform.audit.best_effort_failed" for entry in logs)
