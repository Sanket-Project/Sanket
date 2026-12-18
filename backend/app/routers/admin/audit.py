"""The platform audit log (spec §7.1, §9): every console action, read fresh."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import AuditPageOut
from app.services.admin import platform_read
from app.services.admin.overview import platform_event_out

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


@router.get("/audit", response_model=AuditPageOut)
async def audit_log(
    request: Request,
    principal: Reader,
    actor: uuid.UUID | None = None,
    action: Annotated[str | None, Query(max_length=100)] = None,
    tenant: uuid.UUID | None = None,
    outcome: Literal["success", "failure", "denied"] | None = None,
    from_at: Annotated[datetime | None, Query(alias="from")] = None,
    to_at: Annotated[datetime | None, Query(alias="to")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> AuditPageOut:
    result = await platform_read.call(
        request,
        principal,
        "audit_events",
        max_age_s=0,
        actor=actor,
        action=action or None,
        tenant=tenant,
        outcome=outcome,
        from_at=from_at,
        to_at=to_at,
        limit=page_size,
        offset=(page - 1) * page_size,
    )
    return AuditPageOut(
        items=[platform_event_out(row) for row in result.rows],
        total=int(result.rows[0]["total"]) if result.rows else 0,
        page=page,
        page_size=page_size,
        observed_at=result.observed_at,
    )
