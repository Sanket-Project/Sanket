"""The console bell: notifications computed on every read (spec §9)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import NotificationOut, NotificationsOut
from app.services.admin import health as health_service
from app.services.admin import overview as overview_service
from app.services.admin import platform_read
from app.services.admin.notifications import compute_notifications

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


@router.get("/notifications", response_model=NotificationsOut)
async def notifications(request: Request, principal: Reader) -> NotificationsOut:
    now = datetime.now(UTC)
    components = await health_service.check_all(request, principal)
    directory, overview = await overview_service.load_overview(
        request, principal, now=now, max_age_s=0, components=components
    )
    # Both reads were refreshed just now by load_overview, so these are cache hits.
    tenants = await platform_read.call(request, principal, "tenants")
    integrations = await platform_read.call(request, principal, "integrations")
    items = compute_notifications(
        directory,
        overview,
        components,
        now,
        integration_errors=overview_service.integration_errors(tenants.rows, integrations.rows),
    )
    return NotificationsOut(
        items=[
            NotificationOut(
                id=n.id,
                severity=n.severity,
                title=n.title,
                href=n.href,
                occurred_at=n.occurred_at,
            )
            for n in items
        ],
        attention=sum(1 for n in items if n.severity in ("critical", "warning")),
        observed_at=overview.observed_at,
    )
