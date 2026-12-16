"""SKU board: Good / Mid / Low cards for the active industry."""

from __future__ import annotations

import uuid
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request

from app.config import get_settings
from app.core.cache import get_response_cache
from app.models.enums import IndustryCode
from app.routers.industry_router import ActiveIndustry, TenantId
from app.services.decision_builder import latest_completed_run
from app.services.forecast_board import board, board_cards
from app.services.forecast_board_why import why
from app.services.hybrid_board import latest_hybrid

router = APIRouter(prefix="/forecasts/board", tags=["forecast"])

BoardFilter = Literal["order", "move", "excess", "needs_check"]
BoardGroup = Literal["good", "mid", "low", "new", "all"]
BoardSource = Literal["baseline", "hybrid"]


async def _version(request: Request, tenant_id, industry: str, source: str) -> str:
    """Changes when a forecast, scenario or decision refresh lands, so results show at once."""
    ind = IndustryCode(industry)
    async with request.app.state.db.session(str(tenant_id)) as session:
        run = await latest_completed_run(session, tenant_id, ind)
        hybrid = await latest_hybrid(session, tenant_id, ind) if source == "hybrid" else None
    base = f"{run.id}:{(run.metrics or {}).get('decisions_refreshed_at')}" if run else "none"
    return f"{base}:{hybrid.id if hybrid else ''}"


@router.get("")
async def get_board(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    source: BoardSource = "baseline",
    search: str = Query(default="", max_length=200),
    needs_action: bool = False,
    action: Annotated[BoardFilter | None, Query(alias="filter")] = None,
) -> dict[str, Any]:
    async def produce() -> dict[str, Any]:
        async with request.app.state.db.session(str(tenant_id)) as session:
            return await board(
                session,
                tenant_id=tenant_id,
                industry=ctx.code,
                source=source,
                search=search,
                needs=needs_action,
                filter_=action,
            )

    return await get_response_cache(request).get_or_set(
        tenant_id=tenant_id,
        name="forecast:board",
        params={
            "industry": ctx.code,
            "version": await _version(request, tenant_id, ctx.code, source),
            "source": source,
            "search": search,
            "needs": needs_action,
            "filter": action,
        },
        ttl_s=get_settings().api_cache_ttl_s,
        producer=produce,
    )


@router.get("/cards")
async def get_cards(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    group: BoardGroup,
    source: BoardSource = "baseline",
    search: str = Query(default="", max_length=200),
    needs_action: bool = False,
    action: Annotated[BoardFilter | None, Query(alias="filter")] = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=24, ge=1, le=60),
) -> dict[str, Any]:
    async def produce() -> dict[str, Any]:
        async with request.app.state.db.session(str(tenant_id)) as session:
            return await board_cards(
                session,
                tenant_id=tenant_id,
                industry=ctx.code,
                group=group,
                source=source,
                search=search,
                needs=needs_action,
                filter_=action,
                offset=offset,
                limit=limit,
            )

    return await get_response_cache(request).get_or_set(
        tenant_id=tenant_id,
        name="forecast:board:cards",
        params={
            "industry": ctx.code,
            "version": await _version(request, tenant_id, ctx.code, source),
            "source": source,
            "group": group,
            "search": search,
            "needs": needs_action,
            "filter": action,
            "offset": offset,
            "limit": limit,
        },
        ttl_s=get_settings().api_cache_ttl_s,
        producer=produce,
    )


@router.get("/skus/{sku_id}/why")
async def get_why(
    sku_id: uuid.UUID,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    source: BoardSource = "baseline",
) -> dict[str, Any]:
    async with request.app.state.db.session(str(tenant_id)) as session:
        data = await why(
            session, tenant_id=tenant_id, industry=ctx.code, sku_id=sku_id, source=source
        )
    if data is None:
        raise HTTPException(status_code=404, detail="SKU not found on the board")
    return data
