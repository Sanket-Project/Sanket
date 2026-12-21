"""Tenant-scoped privacy maintenance. Immutable audit trails are retained."""

import uuid

import structlog
from fastapi import HTTPException
from sqlalchemy import text

from app.core.member_access import forget_member_access
from app.services import audit

log = structlog.get_logger(__name__)


async def erase(session, tenant, user, *, closing=False):
    args = {"t": tenant, "u": user}
    row = (
        await session.execute(
            text("SELECT email,role FROM users WHERE tenant_id=:t AND id=:u FOR UPDATE"), args
        )
    ).first()
    if not row or (not closing and row.role == "owner"):
        raise HTTPException(409, "Transfer ownership or close the workspace first")
    await session.execute(
        text("DELETE FROM invites WHERE tenant_id=:t AND email=:email"),
        {**args, "email": row.email},
    )
    for query in (
        "DELETE FROM refresh_tokens WHERE tenant_id=:t AND user_id=:u",
        "DELETE FROM communication_preferences WHERE tenant_id=:t AND user_id=:u",
        "DELETE FROM communication_deliveries WHERE tenant_id=:t AND user_id=:u",
        """UPDATE users SET email=gen_random_uuid()::text || '@erased.invalid',
             full_name='Erased member', is_active=false, password_hash=NULL, firebase_uid=NULL,
             mfa_enabled=false,mfa_secret=NULL,last_login_at=NULL WHERE tenant_id=:t AND id=:u""",
    ):
        await session.execute(text(query), args)
    await audit.record(
        session,
        tenant_id=tenant,
        user_id=user,
        action="privacy.erased",
        entity_type="user",
        strict=True,
    )
    forget_member_access(user)


async def maintain_workspace(session, tenant: uuid.UUID):
    args = {"t": tenant}
    if not await session.scalar(
        text("SELECT id FROM tenants WHERE id=:t AND account_kind='customer'"), args
    ):
        return
    due = await session.scalar(
        text(
            "SELECT tenant_id FROM privacy_offboarding WHERE tenant_id=:t AND closed_at IS NULL AND due_at<=now() FOR UPDATE"
        ),
        args,
    )
    await session.execute(text("SELECT sanket_expire_workspace_data()"))
    if not due:
        return
    users = await session.scalars(text("SELECT id FROM users WHERE tenant_id=:t ORDER BY id"), args)
    for user in users:
        await erase(session, tenant, user, closing=True)
    await session.execute(text("DELETE FROM invites WHERE tenant_id=:t"), args)
    await session.execute(text("DELETE FROM integration_connections WHERE tenant_id=:t"), args)
    await session.execute(
        text("""UPDATE tenants SET status='cancelled',settings='{}',
        display_name='Closed workspace',slug='closed-'||id::text WHERE id=:t"""),
        args,
    )
    await session.execute(
        text("UPDATE privacy_offboarding SET closed_at=now() WHERE tenant_id=:t"), args
    )
    await audit.record(
        session, tenant_id=tenant, action="privacy.closed", entity_type="tenant", strict=True
    )


async def run_retention(db):
    for tenant in await db.worker_tenant_ids("retention"):
        try:
            async with db.session(str(tenant)) as session:
                await maintain_workspace(session, tenant)
        except Exception as exc:
            log.error("privacy.retention_failed", tenant=str(tenant), error=type(exc).__name__)
