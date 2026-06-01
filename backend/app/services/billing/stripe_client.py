"""Thin async wrapper around the Stripe API.

We isolate Stripe behind this class so tests can swap it for a fake without
touching the SubscriptionManager logic. The actual Stripe SDK is sync, so
we wrap blocking calls in `asyncio.to_thread`.
"""

from __future__ import annotations

import asyncio
import hmac
import time
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import structlog

from app.config import Settings, get_settings

log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class StripeCustomerResult:
    customer_id: str
    email: str


@dataclass(frozen=True, slots=True)
class StripeSubscriptionResult:
    subscription_id: str
    status: str
    current_period_start: int
    current_period_end: int
    cancel_at_period_end: bool


class StripeClient:
    def __init__(self, secret_key: str | None) -> None:
        self.secret_key = secret_key
        self._stripe = None

    def _module(self):
        if self._stripe is not None:
            return self._stripe
        if not self.secret_key:
            raise RuntimeError(
                "Stripe is not configured — set STRIPE_SECRET_KEY before calling billing APIs."
            )
        try:
            import stripe  # type: ignore
        except ImportError as exc:
            raise RuntimeError("pip install stripe>=11.0") from exc
        stripe.api_key = self.secret_key
        self._stripe = stripe
        return stripe

    # ── Customer ──
    async def upsert_customer(
        self, *, email: str, tenant_id: str, name: str | None = None
    ) -> StripeCustomerResult:
        stripe = self._module()

        def _impl() -> StripeCustomerResult:
            existing = stripe.Customer.search(query=f"metadata['tenant_id']:'{tenant_id}'")
            if existing.data:
                c = existing.data[0]
            else:
                c = stripe.Customer.create(
                    email=email, name=name, metadata={"tenant_id": tenant_id}
                )
            return StripeCustomerResult(customer_id=c.id, email=c.email or email)

        return await asyncio.to_thread(_impl)

    # ── Subscription ──
    async def create_subscription(
        self, *, customer_id: str, price_id: str, trial_days: int | None = None
    ) -> StripeSubscriptionResult:
        stripe = self._module()

        def _impl() -> StripeSubscriptionResult:
            kw: dict[str, Any] = {
                "customer": customer_id,
                "items": [{"price": price_id}],
                "expand": ["latest_invoice.payment_intent"],
            }
            if trial_days:
                kw["trial_period_days"] = trial_days
            s = stripe.Subscription.create(**kw)
            return StripeSubscriptionResult(
                subscription_id=s.id,
                status=s.status,
                current_period_start=s.current_period_start,
                current_period_end=s.current_period_end,
                cancel_at_period_end=s.cancel_at_period_end,
            )

        return await asyncio.to_thread(_impl)

    async def cancel_subscription(self, subscription_id: str, *, at_period_end: bool = True) -> None:
        stripe = self._module()

        def _impl() -> None:
            if at_period_end:
                stripe.Subscription.modify(subscription_id, cancel_at_period_end=True)
            else:
                stripe.Subscription.delete(subscription_id)

        await asyncio.to_thread(_impl)

    async def create_billing_portal_session(
        self, *, customer_id: str, return_url: str
    ) -> str:
        stripe = self._module()

        def _impl() -> str:
            session = stripe.billing_portal.Session.create(
                customer=customer_id, return_url=return_url
            )
            return session.url

        return await asyncio.to_thread(_impl)

    # ── Webhook signature verification ──
    def verify_webhook_signature(
        self, payload: bytes, signature: str, webhook_secret: str
    ) -> dict[str, Any]:
        stripe = self._module()
        return stripe.Webhook.construct_event(payload, signature, webhook_secret)


@lru_cache(maxsize=1)
def get_stripe_client(settings: Settings | None = None) -> StripeClient:
    settings = settings or get_settings()
    return StripeClient(secret_key=getattr(settings, "stripe_secret_key", None))


def constant_time_compare(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


def utc_now_sec() -> int:
    return int(time.time())
