"""One customer's console pages (spec §5.5): every read is scoped to the URL's tenant."""

import uuid
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.routers.admin.tenants import customer_row_out
from app.schemas.admin import TenantDetailOut, TenantProfileOut
from app.services.admin import audit as platform_audit
from app.services.admin import tenants as directory_service
from app.services.admin.platform_read import PlatformReadUnavailable
from app.services.admin.tenant_scope import tenant_session

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


@router.get("/tenants/{tenant_id}", response_model=TenantDetailOut)
async def tenant_detail(
    request: Request, tenant_id: uuid.UUID, principal: Reader
) -> TenantDetailOut:
    async with tenant_session(request, tenant_id) as (session, ref):
        await platform_audit.record_platform_event(
            session,
            actor_user_id=principal.user_id,
            action="platform.tenant.view",
            target_type="tenant",
            target_id=str(tenant_id),
            tenant_id=tenant_id,
            request=request,
        )
        profile = TenantProfileOut(**asdict(ref))

    summary = None
    reason: str | None = None
    observed_at: datetime | None = None
    try:
        directory, observed_at = await directory_service.load_directory(
            request, principal, now=datetime.now(UTC)
        )
    except PlatformReadUnavailable as exc:
        reason = exc.reason
    else:
        row = next(
            (r for r in [*directory.customers, *directory.others] if r.tenant_id == tenant_id),
            None,
        )
        summary = customer_row_out(row) if row is not None else None
    return TenantDetailOut(
        profile=profile,
        summary=summary,
        summary_unavailable_reason=reason,
        observed_at=observed_at,
        support_session=None,
    )
