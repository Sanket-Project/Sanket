from __future__ import annotations

import json
from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.config import Settings, get_settings
from app.core.exceptions import NotFoundError
from app.core.rbac import require_admin_db
from app.middleware.rate_limit import client_ip_from_request
from app.models.billing import MeterKind, Plan, Subscription
from app.models.product import Sku
from app.models.tenant import Tenant, User
from app.routers.industry_router import TenantId, UserId
from app.services import audit, usage
from app.services.billing import (
    BillingNotConfiguredError,
    PlanChangeNotSupportedError,
    SubscriptionManager,
    TrialAlreadyUsedError,
    current_subscription,
    get_razorpay_client,
    is_free_trial,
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



class VerifySubscriptionBody(BaseModel):
    razorpay_subscription_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class CreateOrderBody(BaseModel):
    amount: int  # in paise
    currency: str = "INR"
    receipt: str | None = None
    notes: dict[str, Any] | None = None

    @field_validator("amount")
    @classmethod
    def _min_amount(cls, v: int) -> int:
        if v < 100:
            raise ValueError("Amount must be at least 100 paise (₹1.00)")
        return v


class VerifyOrderPaymentBody(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class CancelBody(BaseModel):
    at_period_end: bool = True


class PortalSessionBody(BaseModel):
    return_url: str


@router.get("/config")
async def billing_config(settings: SettingsDep) -> dict[str, Any]:
    key_id = getattr(settings, "razorpay_key_id", None)
    key_secret = getattr(settings, "razorpay_key_secret", None)
    return {
        "configured": bool(key_id and key_secret),
        "key_id": key_id if key_id else None,
    }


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


def _summary(sub: Subscription) -> dict[str, Any]:
    """The one subscription shape the SPA reads (paywall, Billing, onboarding)."""
    return {
        "id": str(sub.id),
        "plan_id": sub.plan_id,
        "status": sub.status.value,
        "current_period_start": sub.current_period_start.isoformat(),
        "current_period_end": sub.current_period_end.isoformat(),
        "cancel_at_period_end": sub.cancel_at_period_end,
        "razorpay_subscription_id": sub.razorpay_subscription_id,
        "is_free_trial": is_free_trial(sub),
    }


@router.get("/subscription")
async def get_subscription(request: Request, tenant_id: TenantId) -> dict[str, Any] | None:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        sub = await current_subscription(session, tenant_id)
        return _summary(sub) if sub is not None else None


@router.post("/trial", status_code=201)
async def start_trial(
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    """Start the workspace's one free trial. No card, no Razorpay (D1)."""
    db = request.app.state.db
    mgr = SubscriptionManager(get_razorpay_client(settings))
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.start_trial(session, tenant_id=tenant_id)
        except TrialAlreadyUsedError as exc:
            raise HTTPException(
                status_code=409, detail="This workspace has already used its free trial."
            ) from exc
        except BillingNotConfiguredError as exc:
            log.error("billing.trial.not_configured", error=str(exc))
            raise HTTPException(
                status_code=503, detail="Free trials are not available right now."
            ) from exc
        except IntegrityError as exc:
            # Lost the race for the live-subscription slot (0017).
            raise HTTPException(
                status_code=409, detail="A subscription is already being set up for this workspace."
            ) from exc
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="billing.trial_started",
            entity_type="subscription",
            entity_id=str(sub.id),
            new_value={"plan_id": sub.plan_id, "ends_at": sub.current_period_end.isoformat()},
            ip_address=client_ip_from_request(request, settings.trusted_proxy_count),
            user_agent=request.headers.get("User-Agent"),
            request_id=getattr(request.state, "request_id", None),
        )
        summary = _summary(sub)
    await mgr.flush_notifications()
    return summary


@router.post("/subscription")
async def start_subscription(
    body: StartSubscriptionBody,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    db = request.app.state.db
    mgr = SubscriptionManager(get_razorpay_client(settings))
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
        except BillingNotConfiguredError as exc:
            # Operator error. Don't leak the internal hint to the client.
            log.error("billing.start.not_configured", plan=body.plan_id, error=str(exc))
            raise HTTPException(
                status_code=503,
                detail="Payments are temporarily unavailable. Please try again later.",
            ) from exc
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
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        # short_url is the Razorpay-hosted page where the customer authorizes
        # the mandate / makes the first payment. The frontend redirects here.
        short_url = (sub.subscription_metadata or {}).get("short_url")
    # Only now, outside the `async with` (so after commit), do subscribers hear
    # about it. Publishing inside the transaction told clients the subscription
    # was live before the write was durable.
    await mgr.flush_notifications()
    return {
        "id": str(sub.id),
        "plan_id": sub.plan_id,
        "status": sub.status.value,
        "short_url": short_url,
        "razorpay_subscription_id": sub.razorpay_subscription_id,
    }


@router.post("/subscription/verify")
async def verify_subscription(
    body: VerifySubscriptionBody,
    request: Request,
    tenant_id: TenantId,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    db = request.app.state.db
    mgr = SubscriptionManager(get_razorpay_client(settings))
    async with db.session(str(tenant_id)) as session:
        try:
            sub = await mgr.verify_and_activate(
                session,
                tenant_id=tenant_id,
                subscription_id=body.razorpay_subscription_id,
                payment_id=body.razorpay_payment_id,
                signature=body.razorpay_signature,
            )
        except ValueError as exc:
            mgr.discard_notifications()
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    await mgr.flush_notifications()
    return {
        "id": str(sub.id),
        "plan_id": sub.plan_id,
        "status": sub.status.value,
        "current_period_end": sub.current_period_end.isoformat(),
    }


# ── Standard Web Checkout (Orders & One-Time/Mandate Payments) ──
@router.post("/create-order")
async def create_order(
    body: CreateOrderBody,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    """Create a Razorpay order for Standard Web Checkout."""
    if settings.is_production:
        # One-off orders backed the ₹500 test box, which took money for nothing.
        raise HTTPException(status_code=404, detail="Not found")
    if not settings.razorpay_key_id or not settings.razorpay_key_secret:
        raise HTTPException(
            status_code=503,
            detail="Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
        )
    client = get_razorpay_client(settings)
    try:
        order = await client.create_order(
            amount=body.amount,
            currency=body.currency,
            receipt=body.receipt,
            notes=body.notes,
        )
        return {
            "order_id": order.order_id,
            "amount": order.amount,
            "currency": order.currency,
            "status": order.status,
            "receipt": order.receipt,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        log.error("billing.create_order.failed", error=str(exc))
        raise HTTPException(
            status_code=500,
            detail=f"Failed to create Razorpay order: {exc}",
        ) from exc


@router.post("/verify-payment")
async def verify_payment(
    body: VerifyOrderPaymentBody,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    """Verify Razorpay payment signature for Standard Web Checkout."""
    if settings.is_production:
        # One-off orders backed the ₹500 test box, which took money for nothing.
        raise HTTPException(status_code=404, detail="Not found")
    if not settings.razorpay_key_id or not settings.razorpay_key_secret:
        raise HTTPException(
            status_code=503,
            detail="Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
        )
    if (
        not body.razorpay_order_id
        or not body.razorpay_payment_id
        or not body.razorpay_signature
    ):
        raise HTTPException(status_code=400, detail="Missing required payment verification fields")

    client = get_razorpay_client(settings)
    try:
        valid = client.verify_order_signature(
            order_id=body.razorpay_order_id,
            payment_id=body.razorpay_payment_id,
            signature=body.razorpay_signature,
        )
    except Exception as exc:
        log.warning("billing.verify_payment.error", error=str(exc))
        raise HTTPException(status_code=400, detail="Invalid signature verification request") from exc

    if not valid:
        log.warning(
            "billing.verify_payment.signature_mismatch",
            order_id=body.razorpay_order_id,
            payment_id=body.razorpay_payment_id,
        )
        raise HTTPException(status_code=400, detail="Payment signature verification failed")

    return {
        "status": "success",
        "message": "Payment verified successfully",
        "order_id": body.razorpay_order_id,
        "payment_id": body.razorpay_payment_id,
    }


@router.post("/subscription/cancel")
async def cancel_subscription(
    body: CancelBody,
    request: Request,
    tenant_id: TenantId,
    settings: SettingsDep,
    _rbac: None = require_admin_db,
) -> dict[str, Any]:
    db = request.app.state.db
    mgr = SubscriptionManager(get_razorpay_client(settings))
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


@router.post("/portal")
async def billing_portal(
    body: PortalSessionBody,
    request: Request,
    tenant_id: TenantId,
    settings: SettingsDep,
) -> dict[str, str]:
    # Razorpay has no Stripe-style billing portal. We return the subscription's
    # hosted `short_url`, where the customer can view/authorize/manage it.
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        sub = await session.scalar(
            select(Subscription)
            .where(
                Subscription.tenant_id == tenant_id,
                Subscription.razorpay_subscription_id.is_not(None),
            )
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        short_url = (sub.subscription_metadata or {}).get("short_url") if sub else None
        rzp_sub_id = sub.razorpay_subscription_id if sub else None

    if sub is None or not rzp_sub_id:
        raise NotFoundError("Razorpay subscription")

    # Backfill short_url from Razorpay if it wasn't captured at creation time.
    if not short_url:
        fetched = await get_razorpay_client(settings).fetch_subscription(rzp_sub_id)
        short_url = fetched.short_url
    if not short_url:
        raise NotFoundError("Razorpay subscription page")
    return {"url": short_url}


@router.get("/usage")
async def get_usage(request: Request, tenant_id: TenantId) -> dict[str, Any]:
    db = request.app.state.db
    out: dict[str, Any] = {"period_start": None, "period_end": None, "meters": {}}
    async with db.session(str(tenant_id)) as session:
        sub = await current_subscription(session, tenant_id)
        if sub:
            out["period_start"] = sub.current_period_start.isoformat()
            out["period_end"] = sub.current_period_end.isoformat()
            plan = await session.get(Plan, sub.plan_id)
            quotas = (plan.included_quotas if plan else {}) or {}
        else:
            quotas = {}
        # Gauges are counted now; event meters are summed; three meters have no
        # recorder anywhere yet and must not read as zero (spec D-D3).
        not_measured = {MeterKind.forecast_row, MeterKind.training_minute, MeterKind.signal_ingest}
        industry = await session.scalar(select(Tenant.industry).where(Tenant.id == tenant_id))
        gauges = {
            MeterKind.active_sku: await session.scalar(
                select(func.count()).select_from(Sku).where(
                    Sku.tenant_id == tenant_id, Sku.industry == industry, Sku.is_active.is_(True)
                )
            ),
            MeterKind.user_seat: await session.scalar(
                select(func.count()).select_from(User).where(User.tenant_id == tenant_id, User.is_active.is_(True))
            ),
        }
        for meter in MeterKind:
            limit = float(quotas.get(meter.value, float("inf")))
            shown_limit = limit if limit != float("inf") else None
            if meter in not_measured:
                out["meters"][meter.value] = {"used": None, "limit": shown_limit, "pct": 0.0, "measured": False}
                continue
            if meter in gauges:
                used = float(gauges[meter] or 0)
            else:
                used = float(await usage.current_period_usage(session, tenant_id=tenant_id, meter=meter))
            out["meters"][meter.value] = {
                "used": used,
                "limit": shown_limit,
                "pct": (used / limit) if limit and limit != float("inf") else 0.0,
                "measured": True,
            }
    return out


# ── Razorpay webhook receiver (unauthenticated; signature-verified) ──
@router.post("/razorpay/webhook", include_in_schema=False)
async def razorpay_webhook(request: Request, settings: SettingsDep) -> dict[str, str]:
    secret = getattr(settings, "razorpay_webhook_secret", None)
    if not secret:
        raise HTTPException(status_code=503, detail="Razorpay webhook not configured")
    signature = request.headers.get("X-Razorpay-Signature", "")
    body = await request.body()
    client = get_razorpay_client(settings)
    try:
        client.verify_webhook_signature(body, signature, secret)
    except Exception as exc:
        log.warning("billing.razorpay.webhook.bad_signature", error=str(exc))
        raise HTTPException(status_code=400, detail="invalid signature") from exc

    event = json.loads(body)

    # Replay protection: a captured, validly-signed Razorpay event can be
    # replayed (the HMAC still matches). Drop stale events and de-duplicate by
    # the provider event id so a state change is never applied twice.
    if settings.webhook_replay_protection_enabled:
        from app.core.webhook_replay import WebhookReplayError, assert_fresh_and_unique

        delivery_id = request.headers.get("X-Razorpay-Event-Id") or event.get("id") or None
        try:
            await assert_fresh_and_unique(
                getattr(request.app.state, "redis", None),
                provider="razorpay",
                delivery_id=delivery_id,
                event_ts=float(event["created_at"]) if event.get("created_at") else None,
                max_age_s=settings.webhook_replay_max_age_s,
                dedupe_ttl_s=settings.webhook_replay_dedupe_ttl_s,
            )
        except WebhookReplayError as exc:
            # 200 so the provider stops retrying a duplicate; we simply no-op.
            log.info("billing.razorpay.webhook.replay_dropped", reason=exc.reason)
            return {"received": "duplicate"}

    db = request.app.state.db
    mgr = SubscriptionManager(client)
    payload = event.get("payload", {})
    subscription = payload.get("subscription", {}).get("entity", {}) or {}
    payment = payload.get("payment", {}).get("entity", {}) or {}
    sub_id = subscription.get("id") or payment.get("subscription_id")
    resolved_tenant = await db.lookup_tenant("subscription", sub_id)
    async with db.session(str(resolved_tenant) if resolved_tenant else None) as session:
        await mgr.handle_razorpay_event(session, event)
    await mgr.flush_notifications()
    return {"received": "ok"}
