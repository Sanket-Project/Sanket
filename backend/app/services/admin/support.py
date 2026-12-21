"""Support sessions (spec §6.2): time-boxed, with a reason, in both audit logs.

The writer functions own the rules (an active operator, a customer workspace, at
most two hours, only the owner or a super admin may end one). This module calls
them in the caller's transaction and records each change where the customer can
see it too.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import HTTPException, Request
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.platform_authz import PlatformAccessError, PlatformPrincipal
from app.schemas.admin import OpenSupportSessionIn, SupportSessionEndedOut, SupportSessionOut
from app.services.admin.audit import record_best_effort, record_tenant_mutation
from app.services.admin.tenant_scope import bind_tenant, tenant_session

_OPEN = text(
    "SELECT session_id, expires_at FROM sanket_platform_open_support_session(:a, :t, :r, :m)"
)
_ACTIVE = text(
    "SELECT session_id, reason, expires_at FROM sanket_platform_support_session_active(:a, :t)"
)
_END = text("SELECT ended_at, tenant_id FROM sanket_platform_end_support_session(:a, :s)")


def _sqlstate(exc: DBAPIError) -> str | None:
    for candidate in (exc.orig, getattr(exc.orig, "__cause__", None)):
        code = getattr(candidate, "sqlstate", None) or getattr(candidate, "pgcode", None)
        if code:
            return str(code)
    return None


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Not Found")


def _writer_error(exc: DBAPIError) -> Exception:
    code = _sqlstate(exc)
    if code == "P0002":
        return _not_found()
    if code == "42501":
        return PlatformAccessError("Your platform role does not allow this", "permission_denied")
    return exc


async def active_in(
    session: AsyncSession, actor_id: uuid.UUID, tenant_id: uuid.UUID
) -> SupportSessionOut | None:
    """The actor's live session for ``tenant_id``, inside an already-open session."""
    row = (await session.execute(_ACTIVE, {"a": actor_id, "t": tenant_id})).mappings().first()
    if row is None:
        return None
    return SupportSessionOut(
        session_id=row["session_id"],
        tenant_id=tenant_id,
        reason=row["reason"],
        expires_at=row["expires_at"],
    )


async def open_session(
    request: Request,
    principal: PlatformPrincipal,
    tenant_id: uuid.UUID,
    body: OpenSupportSessionIn,
) -> SupportSessionOut:
    cap = get_settings().platform_support_session_max_minutes
    if body.duration_minutes > cap:
        await record_best_effort(
            request.app.state.db,
            actor_user_id=principal.user_id,
            tenant_id=tenant_id,
            action="platform.support_session.open",
            target_type="support_session",
            outcome="denied",
            detail={"reason": "duration_exceeded", "duration_minutes": body.duration_minutes},
            request=request,
        )
        raise HTTPException(status_code=422, detail=f"Support sessions last at most {cap} minutes")
    async with tenant_session(request, tenant_id) as (session, ref):
        try:
            row = (
                (
                    await session.execute(
                        _OPEN,
                        {
                            "a": principal.user_id,
                            "t": tenant_id,
                            "r": body.reason,
                            "m": body.duration_minutes,
                        },
                    )
                )
                .mappings()
                .one()
            )
        except DBAPIError as exc:
            raise _writer_error(exc) from exc
        expires_at: datetime = row["expires_at"]
        await record_tenant_mutation(
            session,
            actor=principal.actor,
            tenant_id=tenant_id,
            industry=ref.industry,
            action="platform.support_session.open",
            entity_type="support_session",
            entity_id=str(row["session_id"]),
            reason=body.reason,
            details={
                "expires_at": expires_at.isoformat(),
                "duration_minutes": body.duration_minutes,
            },
            request=request,
        )
    return SupportSessionOut(
        session_id=row["session_id"], tenant_id=tenant_id, reason=body.reason, expires_at=expires_at
    )


async def active_session(
    request: Request, principal: PlatformPrincipal, tenant_id: uuid.UUID
) -> SupportSessionOut | None:
    async with tenant_session(request, tenant_id) as (session, _):
        return await active_in(session, principal.user_id, tenant_id)


async def end_session(
    request: Request, principal: PlatformPrincipal, session_id: uuid.UUID
) -> SupportSessionEndedOut:
    async with request.app.state.db.session() as session:
        try:
            row = (
                (await session.execute(_END, {"a": principal.user_id, "s": session_id}))
                .mappings()
                .one()
            )
        except DBAPIError as exc:
            raise _writer_error(exc) from exc
        tenant_id: uuid.UUID = row["tenant_id"]
        ref = await bind_tenant(session, tenant_id)
        if ref is None:  # the workspace went away under the session; nothing to record against
            raise _not_found()
        await record_tenant_mutation(
            session,
            actor=principal.actor,
            tenant_id=tenant_id,
            industry=ref.industry,
            action="platform.support_session.end",
            entity_type="support_session",
            entity_id=str(session_id),
            reason="Support session ended",
            details={},
            request=request,
        )
    return SupportSessionEndedOut(
        session_id=session_id, tenant_id=tenant_id, ended_at=row["ended_at"]
    )
