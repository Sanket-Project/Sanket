from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.billing import Plan, Subscription, SubscriptionStatus
from app.models.tenant import Tenant, User
from app.realtime import RealtimeEvent, get_connection_manager
from app.services.billing.stripe_client import StripeClient

log = structlog.get_logger(__name__)


class SubscriptionManager:
    def __init__(self, stripe_client: StripeClient) -> None:
        self._stripe = stripe_client

    async def start_subscription(
        self,
        session: AsyncSession,
        *,
        tenant_id: uuid.UUID,
        plan_id: str,
        billing_email: str,
        trial_days: int | None = 14,
    ) -> Subscription:
        plan = await session.get(Plan, plan_id)
        if plan is None:
            raise ValueError(f"Plan '{plan_id}' not found")

        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise ValueError(f"Tenant '{tenant_id}' not found")

        if plan.stripe_price_id:
            customer = await self._stripe.upsert_customer(
                email=billing_email, tenant_id=str(tenant_id), name=tenant.display_name
            )
            stripe_sub = await self._stripe.create_subscription(
                customer_id=customer.customer_id,
                price_id=plan.stripe_price_id,
                trial_days=trial_days,
            )
            sub = Subscription(
                tenant_id=tenant_id,
                plan_id=plan_id,
                status=SubscriptionStatus(stripe_sub.status)
                    if stripe_sub.status in SubscriptionStatus._value2member_map_
                    else SubscriptionStatus.incomplete,
                stripe_customer_id=customer.customer_id,
                stripe_subscription_id=stripe_sub.subscription_id,
                current_period_start=datetime.fromtimestamp(stripe_sub.current_period_start, tz=UTC),
                current_period_end=datetime.fromtimestamp(stripe_sub.current_period_end, tz=UTC),
                cancel_at_period_end=stripe_sub.cancel_at_period_end,
            )
        else:
            # Enterprise (custom-billed) or free-trial without Stripe integration
            from datetime import timedelta
            now = datetime.now(tz=UTC)
            sub = Subscription(
                tenant_id=tenant_id,
                plan_id=plan_id,
                status=SubscriptionStatus.trialing,
                current_period_start=now,
                current_period_end=now + timedelta(days=trial_days or 30),
            )

        session.add(sub)
        await session.flush()
        log.info("billing.subscription.created", tenant=str(tenant_id), plan=plan_id)
        await self._notify(tenant_id, sub)
        return sub

    async def cancel(
        self,
        session: AsyncSession,
        *,
        tenant_id: uuid.UUID,
        at_period_end: bool = True,
    ) -> Subscription:
        sub = await self._active(session, tenant_id)
        if sub is None:
            raise ValueError("No active subscription")

        if sub.stripe_subscription_id:
            await self._stripe.cancel_subscription(
                sub.stripe_subscription_id, at_period_end=at_period_end
            )

        sub.cancel_at_period_end = at_period_end
        if not at_period_end:
            sub.status = SubscriptionStatus.cancelled
            sub.cancelled_at = datetime.now(tz=UTC)
        await self._notify(tenant_id, sub)
        return sub

    async def handle_stripe_event(
        self, session: AsyncSession, event: dict[str, Any]
    ) -> None:
        """Apply a verified Stripe webhook event to our local Subscription row."""
        etype = event.get("type", "")
        obj = event.get("data", {}).get("object", {}) or {}
        sub_id = obj.get("id") or obj.get("subscription")
        if not sub_id or not str(sub_id).startswith("sub_"):
            return

        row = await session.scalar(
            select(Subscription).where(Subscription.stripe_subscription_id == sub_id)
        )
        if row is None:
            log.warning("billing.stripe.unknown_subscription", id=sub_id, event=etype)
            return

        if etype.startswith("customer.subscription"):
            status_val = obj.get("status", row.status.value)
            try:
                row.status = SubscriptionStatus(status_val)
            except ValueError:
                pass
            cps = obj.get("current_period_start")
            cpe = obj.get("current_period_end")
            if cps:
                row.current_period_start = datetime.fromtimestamp(cps, tz=UTC)
            if cpe:
                row.current_period_end = datetime.fromtimestamp(cpe, tz=UTC)
            row.cancel_at_period_end = bool(obj.get("cancel_at_period_end", False))
            if etype == "customer.subscription.deleted":
                row.status = SubscriptionStatus.cancelled
                row.cancelled_at = datetime.now(tz=UTC)

        await self._notify(row.tenant_id, row)
        log.info("billing.stripe.event_applied", event=etype, sub=sub_id, status=row.status.value)

    async def _active(self, session: AsyncSession, tenant_id: uuid.UUID) -> Subscription | None:
        res = await session.execute(
            select(Subscription)
            .where(
                Subscription.tenant_id == tenant_id,
                Subscription.status.in_(("trialing", "active", "past_due", "paused")),
            )
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        return res.scalar_one_or_none()

    @staticmethod
    async def _notify(tenant_id: uuid.UUID, sub: Subscription) -> None:
        await get_connection_manager().publish(
            RealtimeEvent(
                type="subscription.updated",
                tenant_id=tenant_id,
                data={
                    "subscription_id": str(sub.id),
                    "plan_id": sub.plan_id,
                    "status": sub.status.value,
                    "cancel_at_period_end": sub.cancel_at_period_end,
                    "period_end": sub.current_period_end.isoformat(),
                },
            )
        )
