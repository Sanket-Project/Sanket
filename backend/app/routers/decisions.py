"""Decision engine API — recommendations, not just predictions.

``GET /decisions`` returns the current queue. ``POST /decisions/refresh``
recomputes it from the latest forecast run. Accept/dismiss record what the
planner actually did, which is what the ROI ledger is later computed from.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import structlog
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, case, or_, select

from app.core.exceptions import AuthenticationError
from app.core.rbac import require_admin
from app.models.enums import DecisionStatus, DecisionUrgency, IndustryCode
from app.models.location import Location
from app.models.product import Sku
from app.models.recommendation import Recommendation
from app.models.tenant import Tenant
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.services import decision_builder
from app.services.decision_builder import load_policy, serialize
from app.services.forecast_gate import assert_forecastable

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/decisions", tags=["decisions"])


class AcceptBody(BaseModel):
    #: Lets the planner commit to a different quantity than we proposed —
    #: the ROI ledger records what they actually ordered, not what we asked for.
    units: int | None = Field(default=None, ge=0, le=10_000_000)
    note: str | None = Field(default=None, max_length=500)


class DismissBody(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class PolicyBody(BaseModel):
    service_level: float = Field(default=0.97, ge=0.50, le=0.999)
    review_period_days: int = Field(default=28, ge=1, le=180)
    holding_cost_pct: float = Field(default=0.25, ge=0.0, le=2.0)
    min_confidence_to_act: int = Field(default=60, ge=0, le=100)


def is_expired(rec: Any, now: datetime) -> bool:
    """A recommendation is past its shelf life at ``expires_at`` (inclusive).

    Its inputs — stock, forecast, lead time — were a snapshot at build time; once
    it expires, acting on it means acting on data nobody has re-checked.
    """
    return rec.expires_at is not None and rec.expires_at <= now


def _serialize(rec: Recommendation, now: datetime, sku_code: str | None = None) -> dict[str, Any]:
    item = serialize(rec, sku_code=sku_code)
    item["expired"] = is_expired(rec, now)
    if item["expired"] and rec.status == DecisionStatus.open:
        item["status"] = str(DecisionStatus.expired)
    return item


async def _sku_codes(session, tenant_id: uuid.UUID, ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not ids:
        return {}
    rows = (
        await session.execute(
            select(Sku.id, Sku.sku_code).where(Sku.tenant_id == tenant_id, Sku.id.in_(ids))
        )
    ).fetchall()
    return {r.id: r.sku_code for r in rows}


@router.get("")
async def list_decisions(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    status: str = Query(default="open", pattern="^(open|accepted|dismissed|expired|all)$"),
    kind: str | None = Query(default=None, pattern="^(purchase_order|excess_stock|safety_stock_update|allocation|transfer)$"),
    limit: int = Query(default=100, ge=1, le=500),
) -> dict[str, Any]:
    """The decision queue for the active industry, most urgent first."""
    db = request.app.state.db
    industry = IndustryCode(ctx.code)
    now = datetime.now(UTC)
    not_expired = or_(Recommendation.expires_at.is_(None), Recommendation.expires_at > now)

    async with db.session(str(tenant_id)) as session:
        stmt = select(Recommendation).where(
            Recommendation.tenant_id == tenant_id,
            Recommendation.industry == industry,
        )
        if status == "open":
            stmt = stmt.where(Recommendation.status == DecisionStatus.open, not_expired)
        elif status == "expired":
            # Rows the next refresh will supersede, plus open rows already past
            # their expiry — both are no longer actionable.
            stmt = stmt.where(
                or_(
                    Recommendation.status == DecisionStatus.expired,
                    and_(Recommendation.status == DecisionStatus.open, ~not_expired),
                )
            )
        elif status != "all":
            stmt = stmt.where(Recommendation.status == DecisionStatus(status))
        if kind:
            stmt = stmt.where(Recommendation.kind == kind)
        urgency_rank = case(
            (Recommendation.urgency == DecisionUrgency.critical, 0),
            (Recommendation.urgency == DecisionUrgency.high, 1),
            (Recommendation.urgency == DecisionUrgency.normal, 2),
            else_=3,
        )
        # Every matching row: the totals and the headline count must describe the
        # whole queue, not whichever page a caller asked for. Urgency is ordered
        # in SQL so a short page still starts with the most urgent decision.
        rows = (
            await session.execute(
                stmt.order_by(urgency_rank, Recommendation.confidence.desc(), Recommendation.created_at.desc())
            )
        ).scalars().all()
        page = rows[:limit]
        codes = await _sku_codes(session, tenant_id, [r.sku_id for r in rows])
        location_ids = {lid for r in page for lid in (r.location_id, r.source_location_id) if lid}
        location_codes = dict((await session.execute(
            select(Location.id, Location.code).where(
                Location.tenant_id == tenant_id, Location.id.in_(location_ids))
        )).all()) if location_ids else {}

    every = [_serialize(r, now, sku_code=codes.get(r.sku_id)) for r in rows]
    items = every[:limit]
    for item, rec in zip(items, page, strict=True):
        item["location_code"] = location_codes.get(rec.location_id)
        item["source_location_code"] = location_codes.get(rec.source_location_id)

    return {
        "industry": ctx.code,
        "status": status,
        "count": len(items),
        "total": len(every),
        "decisions": items,
        "totals": _totals(every),
    }


def _sum_known(values: list[Any]) -> float | None:
    """Sum money figures, or None when any is unknown — a partial sum of only
    the valued SKUs would read as the portfolio total."""
    if any(v is None for v in values):
        return None
    return round(sum(float(v) for v in values), 2)


def _totals(items: list[dict]) -> dict[str, Any]:
    orders = [i for i in items if i["kind"] == "purchase_order"]

    def econ(key: str) -> list[Any]:
        return [i["economics"].get(key) for i in orders]

    money = {
        "capital_committed": _sum_known(econ("capital_committed")),
        "working_capital_released_vs_baseline": _sum_known(econ("working_capital_released")),
        "revenue_protected": _sum_known(econ("revenue_protected")),
    }
    return {
        "purchase_orders": len(orders),
        "units_to_order": sum(i["recommended_units"] for i in orders),
        **money,
        "money_complete": all(v is not None for v in money.values()),
        "critical": sum(1 for i in items if i["urgency"] == "critical"),
        "currency": orders[0]["currency"] if orders else (items[0]["currency"] if items else "INR"),
    }


@router.post("/refresh")
async def refresh_decisions(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
) -> dict[str, Any]:
    """Recompute the queue from the latest completed forecast run."""
    db = request.app.state.db

    async with db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        await assert_forecastable(session, tenant_id=tenant_id, industry=ctx.code)
        result, rows = await decision_builder.refresh(
            session,
            tenant_id=tenant_id,
            industry=ctx.code,
            tenant_settings=tenant.settings,
        )
        codes = await _sku_codes(session, tenant_id, [r.sku_id for r in rows])
        items = [serialize(r, sku_code=codes.get(r.sku_id)) for r in rows]

    if not rows and result.reason:
        # Not an error — a tenant with no forecast yet is a normal state, and
        # the reason is the actionable part of the response.
        return {
            "industry": ctx.code,
            "generated": 0,
            "skus_evaluated": result.skus_evaluated,
            "reason": result.reason,
            "skipped": result.skipped,
            "notes": result.notes,
            "decisions": [],
            "totals": _totals([]),
        }

    return {
        "industry": ctx.code,
        "generated": len(items),
        "skus_evaluated": result.skus_evaluated,
        "run_id": str(result.run_id) if result.run_id else None,
        "skipped": result.skipped,
        "notes": result.notes,
        "decisions": items,
        "totals": _totals(items),
    }


@router.post("/{decision_id}/accept")
async def accept_decision(
    decision_id: uuid.UUID,
    body: AcceptBody,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> dict[str, Any]:
    """Record that the planner is acting on this recommendation."""
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        rec = await _load(session, tenant_id, ctx.code, decision_id)
        if rec.status != DecisionStatus.open:
            raise HTTPException(status_code=409, detail=f"Already {rec.status}")
        if rec.expires_at is not None and is_expired(rec, datetime.now(UTC)):
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Recommendation expired at {rec.expires_at.isoformat()}. "
                    "Recompute decisions to act on current stock, forecast and lead-time inputs."
                ),
            )
        rec.status = DecisionStatus.accepted
        rec.accepted_units = body.units if body.units is not None else rec.recommended_units
        rec.decided_at = datetime.now(UTC)
        rec.decided_by = user_id
        if body.note:
            rec.dismissal_reason = None
            econ = dict(rec.economics or {})
            econ["note"] = body.note
            rec.economics = econ
        await session.flush()
        payload = serialize(rec)

    log.info("decisions.accepted", tenant_id=str(tenant_id), decision_id=str(decision_id))
    return payload


@router.post("/{decision_id}/dismiss")
async def dismiss_decision(
    decision_id: uuid.UUID,
    body: DismissBody,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
) -> dict[str, Any]:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        rec = await _load(session, tenant_id, ctx.code, decision_id)
        if rec.status != DecisionStatus.open:
            raise HTTPException(status_code=409, detail=f"Already {rec.status}")
        rec.status = DecisionStatus.dismissed
        rec.decided_at = datetime.now(UTC)
        rec.decided_by = user_id
        rec.dismissal_reason = body.reason
        await session.flush()
        payload = serialize(rec)

    log.info("decisions.dismissed", tenant_id=str(tenant_id), decision_id=str(decision_id))
    return payload


@router.get("/policy")
async def get_policy(request: Request, tenant_id: TenantId) -> dict[str, Any]:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        policy = load_policy(tenant.settings)
    return {
        "service_level": policy.service_level,
        "review_period_days": policy.review_period_days,
        "holding_cost_pct": policy.holding_cost_pct,
        "min_confidence_to_act": policy.min_confidence_to_act,
    }


@router.put("/policy")
async def update_policy(
    body: PolicyBody,
    request: Request,
    tenant_id: TenantId,
    _rbac: None = require_admin,
) -> dict[str, Any]:
    """Ordering policy is a commercial commitment (service level, review cycle),
    so it is admin-only like the other tenant-wide settings."""
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        settings = dict(tenant.settings or {})
        settings["decisions"] = body.model_dump(mode="json")
        tenant.settings = settings
        await session.flush()

    log.info("decisions.policy.updated", tenant_id=str(tenant_id))
    return body.model_dump(mode="json")


async def _load(
    session, tenant_id: uuid.UUID, industry: str, decision_id: uuid.UUID
) -> Recommendation:
    rec = await session.scalar(
        select(Recommendation).where(
            Recommendation.id == decision_id,
            Recommendation.tenant_id == tenant_id,
            Recommendation.industry == IndustryCode(industry),
        )
    )
    if rec is None:
        raise HTTPException(status_code=404, detail="Recommendation not found")
    return rec
