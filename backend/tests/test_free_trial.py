"""A free trial that needs no card, and turns into a paid plan cleanly.

Decisions D1-D3 in docs/superpowers/specs/2026-11-28-first-run-access-trial-design.md:
the trial never calls Razorpay; paying during it bills at checkout and ends it;
paid plans never carry a Razorpay trial. These run on real PostgreSQL because
the property that matters (never two live subscriptions) is the partial unique
index from migration 0017.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import text

from app.models.billing import Subscription, SubscriptionStatus
from app.services.billing.razorpay_client import (
    RazorpayClient,
    RazorpayPaymentResult,
    RazorpaySubscriptionResult,
)
from app.services.billing.subscription_manager import (
    FREE_TRIAL_PLAN_ID,
    SubscriptionManager,
    TrialAlreadyUsedError,
    current_subscription,
    is_free_trial,
)

pytestmark = pytest.mark.asyncio


def _provider() -> MagicMock:
    """Razorpay stand-in: records calls, never reaches the network."""
    provider = MagicMock(spec=RazorpayClient)

    async def _create(**_: object) -> RazorpaySubscriptionResult:
        return RazorpaySubscriptionResult(
            subscription_id=f"sub_{uuid.uuid4().hex[:14]}",
            status="created",
            current_period_start=None,
            current_period_end=None,
            short_url="https://rzp.io/i/test",
        )

    provider.create_subscription = AsyncMock(side_effect=_create)
    provider.verify_payment_signature = MagicMock(return_value=True)
    provider.fetch_payment = AsyncMock()
    return provider


async def _rows(db_session, tenant_id) -> list[tuple]:
    result = await db_session.execute(
        text(
            "SELECT razorpay_subscription_id, status::text FROM subscriptions "
            "WHERE tenant_id = :t ORDER BY created_at"
        ),
        {"t": str(tenant_id)},
    )
    return [tuple(r) for r in result.all()]


def _pending(tenant_id, plan_id: str = "scale_monthly") -> Subscription:
    now = datetime.now(tz=UTC)
    return Subscription(
        tenant_id=tenant_id,
        plan_id=plan_id,
        status=SubscriptionStatus.incomplete,
        razorpay_subscription_id=f"sub_{uuid.uuid4().hex[:14]}",
        current_period_start=now,
        current_period_end=now + timedelta(days=30),
    )


async def test_the_free_trial_needs_no_card_and_no_payment_provider(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    provider = _provider()
    sub = await SubscriptionManager(provider).start_trial(db_session, tenant_id=tenant)
    await db_session.commit()

    assert sub.plan_id == FREE_TRIAL_PLAN_ID == "growth_monthly"
    assert sub.status is SubscriptionStatus.trialing
    assert sub.razorpay_subscription_id is None
    assert sub.current_period_end - sub.current_period_start == timedelta(days=14)
    assert is_free_trial(sub)
    provider.create_subscription.assert_not_awaited()


async def test_a_workspace_gets_one_free_trial_ever(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    mgr = SubscriptionManager(_provider())
    await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.commit()
    with pytest.raises(TrialAlreadyUsedError):
        await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.rollback()


async def test_an_abandoned_checkout_does_not_hide_a_running_trial(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    trial = await SubscriptionManager(_provider()).start_trial(db_session, tenant_id=tenant)
    await db_session.commit()
    db_session.add(_pending(tenant))
    await db_session.commit()

    assert (await current_subscription(db_session, tenant)).id == trial.id


async def test_after_the_trial_ends_the_newest_row_is_current(db_session, make_tenant) -> None:
    tenant = await make_tenant()
    await SubscriptionManager(_provider()).start_trial(db_session, tenant_id=tenant)
    await db_session.execute(
        text("UPDATE subscriptions SET current_period_end = now() - interval '1 day' WHERE tenant_id = :t"),
        {"t": str(tenant)},
    )
    await db_session.commit()
    pending = _pending(tenant)
    db_session.add(pending)
    await db_session.commit()

    assert (await current_subscription(db_session, tenant)).id == pending.id


async def test_a_workspace_without_any_subscription_has_none(db_session, make_tenant) -> None:
    assert await current_subscription(db_session, await make_tenant()) is None
