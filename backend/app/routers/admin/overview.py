"""The console Overview (spec §10.2)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import OverviewOut
from app.services.admin import overview as overview_service

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


@router.get("/overview", response_model=OverviewOut)
async def overview(request: Request, principal: Reader) -> OverviewOut:
    return await overview_service.build_overview(request, principal, now=datetime.now(UTC))
