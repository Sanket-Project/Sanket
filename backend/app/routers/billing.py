from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from app.config import Settings, get_settings
from app.core.exceptions import NotFoundError, PermissionDeniedError
from app.models.billing import MeterKind, Plan, Subscription
from app.routers.industry_router import TenantId, UserId
from app.services import usage
from app.services.billing import SubscriptionManager, get_stripe_client

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/billing", tags=["billing"])
SettingsDep = Annotated[Settings, Depends(get_settings)]


class StartSubscriptionBody(BaseModel):
    plan_id: str
    billing_email: EmailStr
    trial_days: int | None = Field(default=14, ge=0, le=60)


class CancelBody(BaseModel):
    at_period_end: bool = True


class PortalSessionBody(BaseModel):
    return_url: str


@router.get("/plans")
async def list_plans(request: Request) -> list[dict[str, Any]]:
    db = request.app.state.db
    async with db.session_no_rls() as session:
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
    settings: SettingsDep,
) -> dict[str, Any]:
    role = getattr(request.state, "role", "viewer")
    if role not in ("owner", "admin"):
        raise PermissionDeniedError("Only owner/admin can manage billing")
    db = request.app.state.db
    mgr = SubscriptionManager(get_stripe_client(settings))
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.start_subscription(
                session,
                tenant_id=tenant_id,
                plan_id=body.plan_id,
                billing_email=body.billing_email,
                trial_days=body.trial_days,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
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
    settings: SettingsDep,
) -> dict[str, Any]:
    role = getattr(request.state, "role", "viewer")
    if role not in ("owner", "admin"):
        raise PermissionDeniedError("Only owner/admin can manage billing")
    db = request.app.state.db
    mgr = SubscriptionManager(get_stripe_client(settings))
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.cancel(session, tenant_id=tenant_id, at_period_end=body.at_period_end)
        except ValueError as exc:
            raise NotFoundError("Subscription") from exc
    return {"id": str(sub.id), "status": sub.status.value,
            "cancel_at_period_end": sub.cancel_at_period_end}


@router.post("/portal")
async def billing_portal(
    body: PortalSessionBody,
    request: Request,
    tenant_id: TenantId,
    settings: SettingsDep,
) -> dict[str, str]:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        sub = await session.scalar(
            select(Subscription)
            .where(Subscription.tenant_id == tenant_id, Subscription.stripe_customer_id.is_not(None))
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    if sub is None or not sub.stripe_customer_id:
        raise NotFoundError("Stripe customer")
    url = await get_stripe_client(settings).create_billing_portal_session(
        customer_id=sub.stripe_customer_id, return_url=body.return_url
    )
    return {"url": url}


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
            used = float(await usage.current_period_usage(session, tenant_id=tenant_id, meter=meter))
            limit = float(quotas.get(meter.value, float("inf")))
            out["meters"][meter.value] = {
                "used": used,
                "limit": limit if limit != float("inf") else None,
                "pct": (used / limit) if limit and limit != float("inf") else 0.0,
            }
    return out


# ── Stripe webhook receiver (unauthenticated; signature-verified) ──
@router.post("/stripe/webhook", include_in_schema=False)
async def stripe_webhook(request: Request, settings: SettingsDep) -> dict[str, str]:
    secret = getattr(settings, "stripe_webhook_secret", None)
    if not secret:
        raise HTTPException(status_code=503, detail="Stripe webhook not configured")
    signature = request.headers.get("Stripe-Signature", "")
    body = await request.body()
    try:
        event = get_stripe_client(settings).verify_webhook_signature(body, signature, secret)
    except Exception as exc:
        log.warning("billing.stripe.webhook.bad_signature", error=str(exc))
        raise HTTPException(status_code=400, detail="invalid signature") from exc

    db = request.app.state.db
    mgr = SubscriptionManager(get_stripe_client(settings))
    async with db.session_no_rls() as session:
        await mgr.handle_stripe_event(session, event)
    return {"received": "ok"}
