"""One customer's console pages (spec §5.5): every read is scoped to the URL's tenant."""

import uuid
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.routers.admin.tenants import customer_row_out
from app.schemas.admin import (
    ConnectionOut,
    DataCoverageOut,
    SignalsOut,
    TenantAuditPageOut,
    TenantDetailOut,
    TenantProfileOut,
    TenantUsersOut,
)
from app.services.admin import audit as platform_audit
from app.services.admin import data as data_service
from app.services.admin import integrations as integrations_service
from app.services.admin import signals as signals_service
from app.services.admin import support as support_service
from app.services.admin import tenant_audit as tenant_audit_service
from app.services.admin import tenants as directory_service
from app.services.admin import users as users_service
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
        support_session = await support_service.active_in(session, principal.user_id, tenant_id)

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
        support_session=support_session,
    )


@router.get("/tenants/{tenant_id}/users", response_model=TenantUsersOut)
async def tenant_users(request: Request, tenant_id: uuid.UUID, principal: Reader) -> TenantUsersOut:
    async with tenant_session(request, tenant_id) as (session, _):
        return TenantUsersOut(**await users_service.tenant_users(session, tenant_id))


@router.get("/tenants/{tenant_id}/data", response_model=DataCoverageOut)
async def tenant_data(request: Request, tenant_id: uuid.UUID, principal: Reader) -> DataCoverageOut:
    async with tenant_session(request, tenant_id) as (session, ref):
        return DataCoverageOut(
            **await data_service.data_coverage(session, tenant_id, ref.industry.value)
        )


@router.get("/tenants/{tenant_id}/integrations", response_model=list[ConnectionOut])
async def tenant_integrations(
    request: Request, tenant_id: uuid.UUID, principal: Reader
) -> list[ConnectionOut]:
    async with tenant_session(request, tenant_id) as (session, _):
        rows = await integrations_service.tenant_connections(session, tenant_id)
    return [ConnectionOut(**row) for row in rows]


@router.get("/tenants/{tenant_id}/signals", response_model=SignalsOut)
async def tenant_signals(request: Request, tenant_id: uuid.UUID, principal: Reader) -> SignalsOut:
    async with tenant_session(request, tenant_id) as (session, _):
        return SignalsOut(**await signals_service.tenant_signals(session, tenant_id))


@router.get("/tenants/{tenant_id}/audit", response_model=TenantAuditPageOut)
async def tenant_activity(
    request: Request,
    tenant_id: uuid.UUID,
    principal: Reader,
    action: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> TenantAuditPageOut:
    async with tenant_session(request, tenant_id) as (session, _):
        return TenantAuditPageOut(
            **await tenant_audit_service.tenant_audit_page(
                session, tenant_id, action=action, page=page, page_size=page_size
            )
        )
