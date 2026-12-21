"""Fail-closed platform audit, mirrored into the customer's own audit log (spec §7.1)."""

from __future__ import annotations

import ipaddress
import json
import uuid
from dataclasses import dataclass
from typing import Any

import structlog
from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.middleware.rate_limit import client_ip_from_request
from app.models.enums import IndustryCode
from app.services import audit as tenant_audit

log = structlog.get_logger(__name__)

_RECORD = text(
    "SELECT public.sanket_platform_record_event(:actor, :action, :target_type, :target_id, :tenant, "
    ":outcome, CAST(:detail AS jsonb), CAST(:ip AS inet), :user_agent, :request_id)"
)


@dataclass(frozen=True)
class PlatformActor:
    """Who acted. Grants nothing: the database re-checks the role on every write."""

    user_id: uuid.UUID
    email: str
    role: str


def _client_ip(request: Request | None) -> str | None:
    host = (
        client_ip_from_request(request, get_settings().trusted_proxy_count)
        if request is not None
        else None
    )
    try:
        return str(ipaddress.ip_address(host)) if host else None
    except ValueError:
        return None


def _user_agent(request: Request | None) -> str | None:
    return request.headers.get("User-Agent") if request is not None else None


def _request_id(request: Request | None) -> str | None:
    return getattr(request.state, "request_id", None) if request is not None else None


async def record_platform_event(
    session: AsyncSession,
    *,
    actor_user_id: uuid.UUID | None,
    action: str,
    target_type: str,
    target_id: str | None = None,
    tenant_id: uuid.UUID | None = None,
    outcome: str = "success",
    detail: dict[str, Any] | None = None,
    request: Request | None = None,
) -> int:
    """Insert in the caller's transaction. Errors propagate so the action fails with it."""
    event_id = await session.scalar(
        _RECORD,
        {
            "actor": actor_user_id,
            "action": action,
            "target_type": target_type,
            "target_id": target_id,
            "tenant": tenant_id,
            "outcome": outcome,
            "detail": json.dumps(detail or {}, default=str),
            "ip": _client_ip(request),
            "user_agent": _user_agent(request),
            "request_id": _request_id(request),
        },
    )
    if event_id is None:
        raise RuntimeError("platform audit event was not recorded")
    return int(event_id)


async def record_tenant_mutation(
    session: AsyncSession,
    *,
    actor: PlatformActor,
    tenant_id: uuid.UUID,
    industry: IndustryCode,
    action: str,
    entity_type: str,
    entity_id: str | None,
    reason: str,
    details: dict[str, Any],
    old_value: dict[str, Any] | None = None,
    request: Request | None = None,
) -> None:
    """Both logs, same transaction, both strict: the customer sees what staff changed."""
    await record_platform_event(
        session,
        actor_user_id=actor.user_id,
        action=action,
        target_type=entity_type,
        target_id=entity_id,
        tenant_id=tenant_id,
        detail={"reason": reason, **details},
        request=request,
    )
    await tenant_audit.record(
        session,
        tenant_id=tenant_id,
        industry=industry,
        user_id=actor.user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        old_value=old_value,
        new_value={
            "actor_email": actor.email,
            "actor_role": actor.role,
            "reason": reason,
            **details,
        },
        ip_address=_client_ip(request),
        user_agent=_user_agent(request),
        request_id=_request_id(request),
        strict=True,
    )


async def record_best_effort(
    db,
    *,
    actor_user_id: uuid.UUID | None,
    action: str,
    target_type: str,
    outcome: str,
    target_id: str | None = None,
    tenant_id: uuid.UUID | None = None,
    detail: dict[str, Any] | None = None,
    request: Request | None = None,
) -> None:
    """Denied and failed attempts: their own transaction, and they never fail the response."""
    try:
        async with db.session() as session:
            await record_platform_event(
                session,
                actor_user_id=actor_user_id,
                action=action,
                target_type=target_type,
                target_id=target_id,
                tenant_id=tenant_id,
                outcome=outcome,
                detail=detail,
                request=request,
            )
    except Exception as exc:
        log.warning(
            "platform.audit.best_effort_failed", action=action, error_type=type(exc).__name__
        )
