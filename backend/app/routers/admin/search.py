"""Global search over workspaces and people (spec §9). Every search is audited."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.core.platform_authz import PlatformPrincipal, require_permission
from app.schemas.admin import SearchOut, SearchResultOut
from app.services.admin import audit as platform_audit
from app.services.admin import platform_read

router = APIRouter(tags=["platform-admin"])

Reader = Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]


def _href(row: dict) -> str:
    if row["kind"] == "tenant":
        return f"/admin/customers/{row['id']}"
    return f"/admin/customers/{row['tenant_id']}/users"


@router.get("/search", response_model=SearchOut)
async def search(
    request: Request,
    principal: Reader,
    q: Annotated[str, Query(min_length=2, max_length=100)],
) -> SearchOut:
    # Fresh every time: someone searching for a workspace made a minute ago should find it.
    result = await platform_read.call(request, principal, "search", max_age_s=0, query=q)
    results = [
        SearchResultOut(
            kind=row["kind"],
            id=row["id"],
            tenant_id=row["tenant_id"],
            label=row["label"],
            secondary=row["secondary"],
            href=_href(row),
        )
        for row in result.rows
    ]
    async with request.app.state.db.session() as session:
        await platform_audit.record_platform_event(
            session,
            actor_user_id=principal.user_id,
            action="platform.search",
            target_type="search",
            detail={"query_length": len(q), "results": len(results)},
            request=request,
        )
    return SearchOut(results=results)
