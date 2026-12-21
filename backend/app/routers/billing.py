from __future__ import annotations

from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.config import Settings, get_settings
from app.core.exceptions import NotFoundError
from app.core.rbac import require_admin_db
from app.models.billing import MeterKind, Plan, Subscription
from app.routers.industry_router import TenantId, UserId
from app.services import usage
from app.services.billing import (
    ManualActivationRequiredError,
    PlanChangeNotSupportedError,
    SubscriptionManager,
)

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/billing", tags=["billing"])
SettingsDep = Annotated[Settings, Depends(get_settings)]


class StartSubscriptionBody(BaseModel):
    plan_id: str
    billing_email: EmailStr

    # `trial_days` was removed deliberately. It used to be caller-supplied
    # (ge=0, le=60), which let a crafted request mint a 60-day trial on any
    # plan, repeatedly. Trial length now comes from `plans.trial_days` and
    # eligibility is checked server-side. Older clients may still send the
    # field; Pydantic ignores unknown keys by default, so they degrade to the
    # plan's configured trial rather than erroring.


class CancelBody(BaseModel):
    at_period_end: bool = True


@router.get("/plans")
async def list_plans(request: Request) -> list[dict[str, Any]]:
    db = request.app.state.db
    async with db.session() as session:
        result = await session.execute(
            select(Plan).where(Plan.is_active.is_(True)).order_by(Plan.base_price_cents)
        )
        plans = result.scalars().all()
    return [
        {
            "id": p.id,
            "display_name": p.display_name,
            "tier": p.tier,
            "base_price_cents": p.base_price_cents,
            "billing_interval": p.billing_interval,
            "included_quotas": p.included_quotas,
            "overage_rates_cents": p.overage_rates_cents,
        }
        for p in plans
    ]


@router.get("/subscription")
async def get_subscription(request: Request, tenant_id: TenantId) -> dict[str, Any] | None:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        res = await session.execute(
            select(Subscription)
            .where(Subscription.tenant_id == tenant_id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        sub = res.scalar_one_or_none()
    if sub is None:
        return None
    return {
        "id": str(sub.id),
        "plan_id": sub.plan_id,
        "status": sub.status.value,
        "current_period_start": sub.current_period_start.isoformat(),
        "current_period_end": sub.current_period_end.isoformat(),
        "cancel_at_period_end": sub.cancel_at_period_end,
    }


@router.post("/subscription")
async def start_subscription(
    body: StartSubscriptionBody,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    db = request.app.state.db
    mgr = SubscriptionManager()
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.start_subscription(
                session,
                tenant_id=tenant_id,
                plan_id=body.plan_id,
                billing_email=body.billing_email,
            )
        except PlanChangeNotSupportedError as exc:
            # 409, not 422: the request is well-formed, it conflicts with state.
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except ManualActivationRequiredError as exc:
            # No payment provider: a paid plan after the trial is the team's
            # job. Caught before ValueError, which it subclasses.
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except IntegrityError as exc:
            # Lost the race for the tenant's live-subscription slot (0017's
            # partial unique index). A concurrent request already created one.
            log.info("billing.start.concurrent_duplicate", tenant=str(tenant_id))
            raise HTTPException(
                status_code=409,
                detail="A subscription is already being set up for this workspace.",
            ) from exc
    # Only now, outside the `async with` (so after commit), do subscribers hear
    # about it. Publishing inside the transaction told clients the subscription
    # was live before the write was durable.
    await mgr.flush_notifications()
    return {
        "id": str(sub.id),
        "plan_id": sub.plan_id,
        "status": sub.status.value,
    }


@router.post("/subscription/cancel")
async def cancel_subscription(
    body: CancelBody,
    request: Request,
    tenant_id: TenantId,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    db = request.app.state.db
    mgr = SubscriptionManager()
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.cancel(session, tenant_id=tenant_id, at_period_end=body.at_period_end)
        except ValueError as exc:
            mgr.discard_notifications()
            raise NotFoundError("Subscription") from exc
    await mgr.flush_notifications()
    return {
        "id": str(sub.id),
        "status": sub.status.value,
        "cancel_at_period_end": sub.cancel_at_period_end,
    }


@router.get("/usage")
async def get_usage(request: Request, tenant_id: TenantId) -> dict[str, Any]:
    db = request.app.state.db
    out: dict[str, Any] = {"period_start": None, "period_end": None, "meters": {}}
    async with db.session(str(tenant_id)) as session:
        sub = await session.scalar(
            select(Subscription)
            .where(Subscription.tenant_id == tenant_id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        if sub:
            out["period_start"] = sub.current_period_start.isoformat()
            out["period_end"] = sub.current_period_end.isoformat()
            plan = await session.get(Plan, sub.plan_id)
            quotas = (plan.included_quotas if plan else {}) or {}
        else:
            quotas = {}
        for meter in MeterKind:
            used = float(
                await usage.current_period_usage(session, tenant_id=tenant_id, meter=meter)
            )
            limit = float(quotas.get(meter.value, float("inf")))
            out["meters"][meter.value] = {
                "used": used,
                "limit": limit if limit != float("inf") else None,
                "pct": (used / limit) if limit and limit != float("inf") else 0.0,
            }
    return out
