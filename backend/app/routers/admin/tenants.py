"""The customer list (spec §9, §10.3)."""

from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import (
    ActivityName,
    BadgeLevelName,
    CustomerListOut,
    CustomerRowOut,
    CustomerSortName,
    HealthBadgeOut,
    NotCountedOut,
    ReasonOut,
    TenantKindName,
)
from app.services.admin import tenants as directory_service
from app.services.admin.tenants import BADGE_LABEL, REASON_TEXT, CustomerRow

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


def customer_row_out(row: CustomerRow) -> CustomerRowOut:
    fields = asdict(row)
    fields["badge"] = HealthBadgeOut(
        level=row.badge.level,
        label=BADGE_LABEL[row.badge.level],
        reasons=[ReasonOut(code=code, text=REASON_TEXT[code]) for code in row.badge.reasons],
    )
    return CustomerRowOut(**fields)


@router.get("/tenants", response_model=CustomerListOut)
async def list_tenants(
    request: Request,
    principal: Reader,
    q: Annotated[str | None, Query(max_length=200)] = None,
    industry: str | None = None,
    status: str | None = None,
    plan: str | None = None,
    health: BadgeLevelName | None = None,
    activity: ActivityName | None = None,
    kind: TenantKindName = "customer",
    sort: CustomerSortName = "health",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> CustomerListOut:
    now = datetime.now(UTC)
    directory, observed_at = await directory_service.load_directory(request, principal, now=now)
    pool = (
        directory.customers
        if kind == "customer"
        else [row for row in directory.others if row.account_kind == kind]
    )
    rows = directory_service.sort_rows(
        directory_service.filter_rows(
            pool,
            q=q,
            industry=industry,
            status=status,
            plan=plan,
            health=health,
            activity=activity,
            now=now,
        ),
        sort,
    )
    start = (page - 1) * page_size
    return CustomerListOut(
        items=[customer_row_out(row) for row in rows[start : start + page_size]],
        total=len(rows),
        page=page,
        page_size=page_size,
        not_counted=NotCountedOut(**directory.not_counted),
        observed_at=observed_at,
    )
