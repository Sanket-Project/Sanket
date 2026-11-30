"""Trend-fused probabilistic forecast endpoints.

The hybrid forecast runs Chronos inference (~60s+), which is too long for a
synchronous HTTP request behind real proxies/load balancers. So it runs as a
durable background job:

    POST /forecast/hybrid/runs        → 202 { run_id, status: "pending" }
    GET  /forecast/hybrid/runs/{id}   → { status, result?, error? }

The job is enqueued to arq (Redis-backed) and executed by the forecast worker
(`app.workers.forecast_worker`). Progress + completion are also pushed over the
existing WebSocket layer (`forecast.run.progress` / `.completed` / `.failed`),
so the UI can show live progress and avoid polling when WS is connected.

The legacy synchronous `POST /forecast/hybrid` is retained (deprecated) for
backward compatibility — it runs the same job inline and blocks until done.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

import httpx
import structlog
from fastapi import APIRouter, HTTPException, Request
from sqlalchemy import func, select, text

from app.models.enums import IndustryCode
from app.models.product import Product, Sku
from app.models.trend import HybridForecastRun
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.schemas.trends import (
    HybridForecastOut,
    HybridForecastRequest,
    HybridRunAccepted,
    HybridRunStatus,
)
from app.services.forecast_gate import assert_forecastable
from app.services.hybrid_forecast import execute_hybrid_run
from app.services.industry_config import resolve_effective_config

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/forecast", tags=["forecast"])

MAX_SCENARIO_SKUS = 200
UNCATEGORISED = "Uncategorised"


def _category_expr():
    return func.coalesce(func.nullif(func.btrim(Product.category), ""), UNCATEGORISED)


def _active_skus(tenant_id: uuid.UUID, industry: IndustryCode):
    return (
        select(Sku.id, Product.id.label("product_id"), _category_expr().label("category"))
        .join(Product, Product.id == Sku.product_id)
        .where(
            Sku.tenant_id == tenant_id,
            Product.tenant_id == tenant_id,
            Sku.industry == industry,
            Sku.is_active.is_(True),
        )
    )


async def _resolve_scope(
    db, tenant_id: uuid.UUID, industry: IndustryCode, body: HybridForecastRequest
) -> HybridForecastRequest:
    if not body.category and not body.product_ids:
        label = f"{len(body.sku_ids)} SKUs" if body.sku_ids else "All products"
        return body.model_copy(update={"scope_label": label})
    query = _active_skus(tenant_id, industry)
    if body.category:
        query = query.where(func.lower(_category_expr()) == body.category.strip().lower())
    if body.product_ids:
        query = query.where(Product.id.in_(body.product_ids))
    async with db.session(str(tenant_id)) as session:
        rows = (await session.execute(query)).all()
    if not rows:
        raise HTTPException(status_code=422, detail="No active SKUs in this group.")
    if len(rows) > MAX_SCENARIO_SKUS:
        raise HTTPException(
            status_code=422,
            detail=f"This group has {len(rows)} SKUs; scenarios run up to {MAX_SCENARIO_SKUS} at a time. Pick a smaller group.",
        )
    styles = len({r.product_id for r in rows})
    parts = []
    if body.category:
        parts.append(rows[0].category)
    if body.product_ids:
        parts.append(f"{styles} style{'s' if styles != 1 else ''}")
    parts.append(f"{len(rows)} SKUs")
    return body.model_copy(update={"sku_ids": [r.id for r in rows], "scope_label": " · ".join(parts)})


@router.get("/hybrid/scopes")
async def hybrid_scopes(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> dict[str, Any]:
    """Categories and styles a scenario can be limited to, with their active SKU counts."""
    industry = IndustryCode(ctx.code)
    base = _active_skus(tenant_id, industry).subquery()
    async with request.app.state.db.session(str(tenant_id)) as session:
        rows = (
            await session.execute(
                select(Product.id, Product.name, base.c.category, func.count(base.c.id))
                .join(base, base.c.product_id == Product.id)
                .group_by(Product.id, Product.name, base.c.category)
                .order_by(base.c.category, Product.name)
            )
        ).all()
    categories: dict[str, int] = {}
    for _pid, _name, category, count in rows:
        categories[category] = categories.get(category, 0) + int(count)
    return {
        "categories": [{"name": name, "sku_count": n} for name, n in sorted(categories.items())],
        "styles": [
            {"id": str(pid), "name": name, "category": category, "sku_count": int(count)}
            for pid, name, category, count in rows[:500]
        ],
    }


async def _apply_effective_horizon(
    db, tenant_id: uuid.UUID, industry_code: str, body: HybridForecastRequest
) -> HybridForecastRequest:
    """Fill in horizon_weeks from the tenant's effective industry config when the
    client omitted it, so the archetype default / tenant override is honored."""
    if body.horizon_weeks is not None:
        return body
    async with db.session(str(tenant_id)) as session:
        config = await resolve_effective_config(session, tenant_id, industry_code)
    return body.model_copy(update={"horizon_weeks": config.effective_horizon})


async def _create_run_row(
    db, tenant_id: uuid.UUID, industry: IndustryCode, body: HybridForecastRequest
) -> uuid.UUID:
    run_id = uuid.uuid4()
    async with db.session(str(tenant_id)) as session:
        session.add(
            HybridForecastRun(
                id=run_id,
                tenant_id=tenant_id,
                industry=industry,
                horizon_weeks=body.horizon_weeks,
                status="pending",
                request_params=body.model_dump(mode="json"),
            )
        )
    return run_id


@router.post("/hybrid/runs", status_code=202, response_model=HybridRunAccepted)
async def create_hybrid_run(
    body: HybridForecastRequest,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> HybridRunAccepted:
    """Enqueue a hybrid forecast run; returns immediately with a run_id to poll."""
    db = request.app.state.db
    industry = IndustryCode(ctx.code)
    async with db.session(str(tenant_id)) as session:
        await assert_forecastable(session, tenant_id=tenant_id, industry=ctx.code)
    body = await _apply_effective_horizon(db, tenant_id, ctx.code, body)
    body = await _resolve_scope(db, tenant_id, industry, body)
    run_id = await _create_run_row(db, tenant_id, industry, body)

    arq_pool = getattr(request.app.state, "arq", None)
    if arq_pool is not None:
        await arq_pool.enqueue_job(
            "run_hybrid_forecast",
            str(run_id),
            str(tenant_id),
            ctx.code,
            body.model_dump(mode="json"),
        )
        log.info("hybrid.run.enqueued", run_id=str(run_id), tenant=str(tenant_id))
    else:
        # No arq pool (Redis unconfigured) — degrade gracefully to in-process
        # execution so dev without a worker still functions.
        log.warning("hybrid.run.inprocess_fallback", run_id=str(run_id))
        http_client: httpx.AsyncClient | None = getattr(request.app.state, "http", None)
        realtime = getattr(request.app.state, "realtime", None)
        asyncio.create_task(
            execute_hybrid_run(
                db=db,
                http_client=http_client,
                realtime=realtime,
                run_id=run_id,
                tenant_id=tenant_id,
                industry_code=ctx.code,
                body=body,
            )
        )

    return HybridRunAccepted(run_id=run_id, status="pending")


@router.get("/hybrid/runs/latest")
async def latest_hybrid_run(request: Request, ctx: ActiveIndustry, tenant_id: TenantId) -> dict[str, Any]:
    """The newest completed run, without its series, so the page survives a reload."""
    async with request.app.state.db.session(str(tenant_id)) as session:
        row = (await session.execute(text("""
            SELECT id, horizon_weeks, completed_at, result - 'series' AS summary,
                   jsonb_array_length(COALESCE(result->'series', CAST('[]' AS jsonb))) AS series_count,
                   request_params->>'scope_label' AS scope_label
            FROM hybrid_forecast_runs
            WHERE tenant_id=:t AND industry=CAST(:i AS industry_code)
              AND status='completed' AND result IS NOT NULL
            ORDER BY completed_at DESC NULLS LAST LIMIT 1
        """), {"t": tenant_id, "i": ctx.code})).first()
    if row is None:
        return {"run": None}
    return {"run": {"run_id": str(row.id), "horizon_weeks": row.horizon_weeks,
                    "completed_at": row.completed_at.isoformat() if row.completed_at else None,
                    "series_count": row.series_count,
                    "scope": row.scope_label or "All products",
                    "result": row.summary}}


@router.get("/hybrid/runs/{run_id}", response_model=HybridRunStatus)
async def get_hybrid_run(
    run_id: uuid.UUID,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> HybridRunStatus:
    """Poll a hybrid forecast run; `result` is populated once status=completed."""
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        row = await session.scalar(select(HybridForecastRun).where(HybridForecastRun.id == run_id))
    if row is None:
        raise HTTPException(status_code=404, detail="Forecast run not found")

    return HybridRunStatus(
        run_id=row.id,
        status=row.status,
        horizon_weeks=row.horizon_weeks,
        industry=row.industry,
        created_at=row.created_at,
        completed_at=row.completed_at,
        error=row.error,
        result=row.result,
    )


@router.post("/hybrid", response_model=HybridForecastOut, deprecated=True)
async def hybrid_forecast_sync(
    body: HybridForecastRequest,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> HybridForecastOut:
    """Deprecated synchronous variant. Runs the job inline and blocks until done.

    Prefer POST /forecast/hybrid/runs + GET /forecast/hybrid/runs/{id}, which is
    not subject to client/proxy request timeouts. Kept for backward compatibility.
    """
    db = request.app.state.db
    industry = IndustryCode(ctx.code)
    http_client: httpx.AsyncClient | None = getattr(request.app.state, "http", None)
    realtime = getattr(request.app.state, "realtime", None)

    async with db.session(str(tenant_id)) as session:
        await assert_forecastable(session, tenant_id=tenant_id, industry=ctx.code)
    body = await _apply_effective_horizon(db, tenant_id, ctx.code, body)
    body = await _resolve_scope(db, tenant_id, industry, body)
    run_id = await _create_run_row(db, tenant_id, industry, body)
    await execute_hybrid_run(
        db=db,
        http_client=http_client,
        realtime=realtime,
        run_id=run_id,
        tenant_id=tenant_id,
        industry_code=ctx.code,
        body=body,
    )

    async with db.session(str(tenant_id)) as session:
        row = await session.scalar(select(HybridForecastRun).where(HybridForecastRun.id == run_id))
    if row is None or row.status != "completed" or row.result is None:
        detail = row.error if row and row.error else "Hybrid forecast failed"
        raise HTTPException(status_code=502, detail=detail)
    return HybridForecastOut.model_validate(row.result)
