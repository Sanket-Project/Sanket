"""Tenant-scoped privacy maintenance. Immutable audit trails are retained."""

import uuid

import structlog
from fastapi import HTTPException
from sqlalchemy import text

from app.core.member_access import forget_member_access
from app.services import audit

log = structlog.get_logger(__name__)


async def erase(session, tenant, user, *, closing=False) -> str | None:
    args = {"t": tenant, "u": user}
    row = (
        await session.execute(
            text(
                "SELECT email,role,firebase_uid FROM users WHERE tenant_id=:t AND id=:u FOR UPDATE"
            ),
            args,
        )
    ).first()
    if not row or (not closing and row.role == "owner"):
        raise HTTPException(409, "Transfer ownership or close the workspace first")
    firebase_uid: str | None = row.firebase_uid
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
    return firebase_uid


async def delete_firebase_identity(firebase_uid: str | None) -> None:
    """Best-effort removal of the erased member's Firebase identity after DB commit."""
    if not firebase_uid:
        return
    from starlette.concurrency import run_in_threadpool

    from app.config import get_settings

    if not get_settings().firebase_enabled:
        return
    from app.core.firebase_auth import get_verifier

    try:
        await run_in_threadpool(get_verifier().delete_user, firebase_uid)
    except Exception as exc:
        log.warning("privacy.firebase_delete_failed", error=type(exc).__name__)


async def maintain_workspace(session, tenant: uuid.UUID) -> list[str | None]:
    args = {"t": tenant}
    if not await session.scalar(
        text("SELECT id FROM tenants WHERE id=:t AND account_kind='customer'"), args
    ):
        return []
    due = await session.scalar(
        text(
            "SELECT tenant_id FROM privacy_offboarding WHERE tenant_id=:t AND closed_at IS NULL AND due_at<=now() FOR UPDATE"
        ),
        args,
    )
    await session.execute(text("SELECT sanket_expire_workspace_data()"))
    if not due:
        return []
    users = await session.scalars(text("SELECT id FROM users WHERE tenant_id=:t ORDER BY id"), args)
    erased_uids: list[str | None] = []
    for user in users:
        erased_uids.append(await erase(session, tenant, user, closing=True))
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
    return erased_uids


async def run_retention(db):
    for tenant in await db.worker_tenant_ids("retention"):
        try:
            async with db.session(str(tenant)) as session:
                erased_uids = await maintain_workspace(session, tenant)
            for uid in erased_uids:
                await delete_firebase_identity(uid)
        except Exception as exc:
            log.error("privacy.retention_failed", tenant=str(tenant), error=type(exc).__name__)
