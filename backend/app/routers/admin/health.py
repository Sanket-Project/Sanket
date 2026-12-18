"""System health and fleet API metrics (spec §10.6, §11.2)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import ApiMetricsOut, ApiWindow, HealthComponentOut, HealthOut
from app.services.admin import health as health_service

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


@router.get("/health", response_model=HealthOut)
async def system_health(request: Request, principal: Reader) -> HealthOut:
    components = await health_service.check_all(request, principal)
    return HealthOut(
        overall=health_service.overall(components),
        components=[
            HealthComponentOut(
                key=c.key,
                name=c.name,
                status=c.status,
                reason=c.reason,
                latency_ms=c.latency_ms,
                checked_at=c.checked_at,
            )
            for c in components
        ],
        checked_at=datetime.now(UTC),
    )


@router.get("/metrics/api", response_model=ApiMetricsOut)
async def fleet_api_metrics(
    request: Request, principal: Reader, window: Annotated[ApiWindow, Query()] = "1h"
) -> ApiMetricsOut:
    return ApiMetricsOut(**await health_service.api_metrics(request, principal, window))
