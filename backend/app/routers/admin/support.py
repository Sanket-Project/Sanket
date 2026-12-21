"""Support sessions: open, look up and end (spec §6.2)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import (
    ActiveSupportSessionOut,
    OpenSupportSessionIn,
    SupportSessionEndedOut,
    SupportSessionOut,
)
from app.services.admin import support as support_service

router = APIRouter(tags=["platform-admin"])

Opener = Annotated[PlatformPrincipal, Depends(require_permission("support:open"))]


@router.post(
    "/tenants/{tenant_id}/support-sessions",
    response_model=SupportSessionOut,
    status_code=status.HTTP_201_CREATED,
)
async def open_support_session(
    request: Request, tenant_id: uuid.UUID, body: OpenSupportSessionIn, principal: Opener
) -> SupportSessionOut:
    return await support_service.open_session(request, principal, tenant_id, body)


@router.get("/tenants/{tenant_id}/support-sessions/active", response_model=ActiveSupportSessionOut)
async def active_support_session(
    request: Request, tenant_id: uuid.UUID, principal: Opener
) -> ActiveSupportSessionOut:
    return ActiveSupportSessionOut(
        session=await support_service.active_session(request, principal, tenant_id)
    )


@router.post("/support-sessions/{session_id}/end", response_model=SupportSessionEndedOut)
async def end_support_session(
    request: Request, session_id: uuid.UUID, principal: Opener
) -> SupportSessionEndedOut:
    return await support_service.end_session(request, principal, session_id)
