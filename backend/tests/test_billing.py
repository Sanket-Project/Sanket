"""Billing without a payment provider.

Razorpay was removed on 15 December 2026 (docs/superpowers/specs/
2026-12-15-remove-razorpay-design.md). Priced plans now start their trial with
no card; once a workspace has used its trial, paid plans are switched on by the
team, and the API says so with a 409.
"""

from __future__ import annotations

import inspect
import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import text

from app.models.billing import Plan, Subscription, SubscriptionStatus
from app.models.tenant import Tenant
from app.services.billing.subscription_manager import (
    PlanChangeNotSupportedError,
    SubscriptionManager,
)

TEAM_MESSAGE = (
    "Paid plans are switched on by our team for now. Email billing@sanket-supply.com to continue."
)


def _mock_session(*, plan, tenant, live_sub=None, prior_sub_id=None):
    """AsyncMock session wired for start_subscription's access pattern.

    Calls, in order: get(Plan) → get(Tenant) → execute() for the live-slot
    lookup → scalar() for trial eligibility.
    """
    session = AsyncMock()
    session.add = MagicMock()  # AsyncSession.add is synchronous
    session.get.side_effect = [plan, tenant]
    session.execute.return_value = MagicMock(scalar_one_or_none=MagicMock(return_value=live_sub))
    session.scalar.return_value = prior_sub_id
    return session


def _plan(plan_id="growth_monthly", *, price=499500, trial_days=14):
    return Plan(
        id=plan_id,
        display_name="Growth",
        tier="growth",
        base_price_cents=price,
        billing_interval="month",
        trial_days=trial_days,
        included_quotas={},
        overage_rates_cents={},
        is_active=True,
    )


def _tenant(tenant_id):
    return Tenant(id=tenant_id, slug="acme", display_name="Acme Corp")


def _live(tenant_id, plan_id="growth_monthly", status=SubscriptionStatus.active):
    now = datetime.now(tz=UTC)
    return Subscription(
        tenant_id=tenant_id,
        plan_id=plan_id,
        status=status,
        current_period_start=now,
        current_period_end=now + timedelta(days=30),
        cancel_at_period_end=False,
    )


async def _start(session, tenant_id, plan_id="growth_monthly"):
    return await SubscriptionManager().start_subscription(
        session, tenant_id=tenant_id, plan_id=plan_id, billing_email="owner@example.com"
    )


# ── Starting a plan ───────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_priced_plan_starts_its_trial_without_a_payment_provider():
    tenant_id = uuid.uuid4()
    session = _mock_session(plan=_plan(price=499500, trial_days=14), tenant=_tenant(tenant_id))

    sub = await _start(session, tenant_id)

    assert sub.status is SubscriptionStatus.trialing
    assert (sub.current_period_end - sub.current_period_start).days == 14
    session.add.assert_called_once_with(sub)


@pytest.mark.asyncio
async def test_priced_plan_after_the_trial_needs_the_team():
    from app.services.billing.subscription_manager import ManualActivationRequiredError

    tenant_id = uuid.uuid4()
    session = _mock_session(
        plan=_plan(price=1499500, trial_days=14),
        tenant=_tenant(tenant_id),
        prior_sub_id=uuid.uuid4(),
    )

    with pytest.raises(ManualActivationRequiredError, match="switched on by our team"):
        await _start(session, tenant_id, "scale_monthly")

    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_zero_cost_plan_is_incomplete_until_the_team_activates_it():
    """Enterprise is billed out of band: this endpoint never grants it."""
    tenant_id = uuid.uuid4()
    plan = _plan("enterprise_monthly", price=0, trial_days=0)
    session = _mock_session(plan=plan, tenant=_tenant(tenant_id), prior_sub_id="prior")

    sub = await _start(session, tenant_id, "enterprise_monthly")

    assert sub.status is SubscriptionStatus.incomplete


@pytest.mark.asyncio
async def test_trial_length_comes_from_plan_not_caller():
    params = inspect.signature(SubscriptionManager.start_subscription).parameters
    assert "trial_days" not in params, "trial_days must not be caller-supplied"

    tenant_id = uuid.uuid4()
    session = _mock_session(plan=_plan(price=0, trial_days=21), tenant=_tenant(tenant_id))

    sub = await _start(session, tenant_id)

    assert sub.status is SubscriptionStatus.trialing
    assert (sub.current_period_end - sub.current_period_start).days == 21


@pytest.mark.asyncio
async def test_second_trial_is_not_granted():
    """One trial per tenant: a prior subscription row burns it."""
    tenant_id = uuid.uuid4()
    session = _mock_session(
        plan=_plan(price=0, trial_days=14), tenant=_tenant(tenant_id), prior_sub_id=uuid.uuid4()
    )

    sub = await _start(session, tenant_id)

    assert sub.status is SubscriptionStatus.incomplete, "second trial must not be granted"


@pytest.mark.asyncio
async def test_picking_the_same_plan_mid_trial_returns_the_trial():
    tenant_id = uuid.uuid4()
    existing = _live(tenant_id, status=SubscriptionStatus.trialing)
    session = _mock_session(plan=_plan(), tenant=_tenant(tenant_id), live_sub=existing)

    sub = await _start(session, tenant_id)

    assert sub is existing
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_switching_plans_while_live_is_rejected():
    tenant_id = uuid.uuid4()
    session = _mock_session(
        plan=_plan("scale_monthly", price=1499500),
        tenant=_tenant(tenant_id),
        live_sub=_live(tenant_id),
    )

    with pytest.raises(PlanChangeNotSupportedError):
        await _start(session, tenant_id, "scale_monthly")

    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_notifications_are_buffered_until_flush():
    """Realtime events must not escape before the transaction commits."""
    tenant_id = uuid.uuid4()
    mgr = SubscriptionManager()
    session = _mock_session(plan=_plan(price=0, trial_days=0), tenant=_tenant(tenant_id))

    await mgr.start_subscription(
        session, tenant_id=tenant_id, plan_id="growth_monthly", billing_email="a@b.com"
    )
    assert len(mgr._pending_events) == 1

    mgr.discard_notifications()
    assert mgr._pending_events == []


# ── Cancelling ────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_cancel_needs_no_payment_provider():
    tenant_id = uuid.uuid4()
    sub = _live(tenant_id)
    session = AsyncMock()
    session.execute.return_value = MagicMock(scalar_one_or_none=MagicMock(return_value=sub))

    result = await SubscriptionManager().cancel(session, tenant_id=tenant_id, at_period_end=False)

    assert result.status is SubscriptionStatus.cancelled
    assert result.cancelled_at is not None


# ── Over the API ──────────────────────────────────────────────────────────────


async def _workspace_without_subscription(signed_in_workspace, db_session):
    tenant_id, headers = await signed_in_workspace()
    await db_session.execute(
        text("DELETE FROM subscriptions WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()
    return tenant_id, headers


@pytest.mark.asyncio
async def test_new_workspace_starts_a_paid_plan_as_a_trial(client, db_session, signed_in_workspace):
    _, headers = await _workspace_without_subscription(signed_in_workspace, db_session)

    r = await client.post(
        "/api/v1/billing/subscription",
        json={"plan_id": "growth_monthly", "billing_email": "owner@example.com"},
        headers=headers,
    )

    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "trialing"
    assert not [k for k in body if "razorpay" in k or k == "short_url"]


@pytest.mark.asyncio
async def test_paid_plan_after_the_trial_is_409_with_the_team_message(
    client, db_session, signed_in_workspace
):
    tenant_id, headers = await signed_in_workspace()
    await db_session.execute(
        text(
            "UPDATE subscriptions SET status = 'cancelled', "
            "current_period_end = now() - interval '1 day' WHERE tenant_id = :t"
        ),
        {"t": str(tenant_id)},
    )
    await db_session.commit()

    r = await client.post(
        "/api/v1/billing/subscription",
        json={"plan_id": "scale_monthly", "billing_email": "owner@example.com"},
        headers=headers,
    )

    assert r.status_code == 409, r.text
    assert TEAM_MESSAGE in r.text


@pytest.mark.asyncio
async def test_cancel_at_period_end_over_the_api(client, signed_in_workspace):
    _, headers = await signed_in_workspace()

    r = await client.post(
        "/api/v1/billing/subscription/cancel", json={"at_period_end": True}, headers=headers
    )

    assert r.status_code == 200, r.text
    assert r.json()["cancel_at_period_end"] is True


# ── Nothing Razorpay left ─────────────────────────────────────────────────────


REMOVED_ADDRESSES = [
    ("POST", "/api/v1/billing/razorpay/webhook"),
    ("GET", "/api/v1/billing/config"),
    ("POST", "/api/v1/billing/create-order"),
    ("POST", "/api/v1/billing/verify-payment"),
    ("POST", "/api/v1/billing/portal"),
    ("POST", "/api/v1/billing/subscription/verify"),
    ("POST", "/api/create-order"),
    ("POST", "/api/verify-payment"),
]


@pytest.mark.asyncio
@pytest.mark.parametrize(("method", "path"), REMOVED_ADDRESSES)
async def test_payment_addresses_are_gone(client, signed_in_workspace, method, path):
    _, headers = await signed_in_workspace()

    r = await client.request(method, path, json={}, headers=headers)

    assert r.status_code == 404, f"{method} {path} -> {r.status_code}: {r.text[:200]}"


def test_settings_have_no_razorpay_options():
    from app.config import Settings

    assert [name for name in Settings.model_fields if "razorpay" in name] == []
