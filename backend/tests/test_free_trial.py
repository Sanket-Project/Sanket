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
import pytest_asyncio
from sqlalchemy import text

from app.config import get_settings
from app.core.security import hash_password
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


@pytest_asyncio.fixture
async def growth_on_razorpay(db_session):
    """Growth sold through Razorpay for the test; the seeded row has no plan id."""
    await db_session.execute(
        text("UPDATE plans SET razorpay_plan_id = 'plan_test_growth' WHERE id = 'growth_monthly'")
    )
    await db_session.commit()
    yield
    await db_session.rollback()
    await db_session.execute(text("UPDATE plans SET razorpay_plan_id = NULL WHERE id = 'growth_monthly'"))
    await db_session.commit()


async def _trial_then_checkout(db_session, tenant, provider):
    mgr = SubscriptionManager(provider)
    trial = await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.commit()
    paid = await mgr.start_subscription(
        db_session, tenant_id=tenant, plan_id="growth_monthly", billing_email="owner@example.com"
    )
    await db_session.commit()
    return mgr, trial, paid


def _captured(payment_id: str, sub_id: str) -> RazorpayPaymentResult:
    return RazorpayPaymentResult(
        payment_id=payment_id, status="captured", amount=499500, currency="INR", subscription_id=sub_id
    )


async def test_paying_during_the_trial_ends_it_in_the_same_transaction(
    db_session, make_tenant, growth_on_razorpay
) -> None:
    tenant = await make_tenant()
    provider = _provider()
    mgr, trial, paid = await _trial_then_checkout(db_session, tenant, provider)
    assert await _rows(db_session, tenant) == [
        (None, "trialing"),
        (paid.razorpay_subscription_id, "incomplete"),
    ]

    provider.fetch_payment.return_value = _captured("pay_trial_1", paid.razorpay_subscription_id)
    await mgr.verify_and_activate(
        db_session,
        tenant_id=tenant,
        subscription_id=paid.razorpay_subscription_id,
        payment_id="pay_trial_1",
        signature="signed",
    )
    await db_session.commit()  # two live rows would violate 0017's index here

    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "active"),
    ]
    await db_session.refresh(trial)
    assert trial.subscription_metadata["replaced_by"] == str(paid.id)
    assert trial.cancelled_at is not None


async def test_the_razorpay_webhook_also_ends_the_trial(db_session, make_tenant, growth_on_razorpay) -> None:
    tenant = await make_tenant()
    mgr, _trial, paid = await _trial_then_checkout(db_session, tenant, _provider())
    authenticated = {
        "event": "subscription.authenticated",
        "created_at": 1_800_000_000,
        "payload": {"subscription": {"entity": {"id": paid.razorpay_subscription_id, "status": "authenticated"}}},
    }
    await mgr.handle_razorpay_event(db_session, authenticated)
    await db_session.commit()
    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "trialing"),
    ]

    activated = {
        "event": "subscription.activated",
        "created_at": 1_800_000_100,
        "payload": {"subscription": {"entity": {"id": paid.razorpay_subscription_id, "status": "active"}}},
    }
    await mgr.handle_razorpay_event(db_session, activated)
    await db_session.commit()
    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "active"),
    ]


async def test_an_expired_trial_can_still_become_a_paid_plan(db_session, make_tenant, growth_on_razorpay) -> None:
    tenant = await make_tenant()
    provider = _provider()
    mgr = SubscriptionManager(provider)
    await mgr.start_trial(db_session, tenant_id=tenant)
    await db_session.execute(
        text("UPDATE subscriptions SET current_period_end = now() - interval '1 day' WHERE tenant_id = :t"),
        {"t": str(tenant)},
    )
    await db_session.commit()

    paid = await mgr.start_subscription(
        db_session, tenant_id=tenant, plan_id="growth_monthly", billing_email="owner@example.com"
    )
    await db_session.commit()
    provider.fetch_payment.return_value = _captured("pay_late_1", paid.razorpay_subscription_id)
    await mgr.verify_and_activate(
        db_session,
        tenant_id=tenant,
        subscription_id=paid.razorpay_subscription_id,
        payment_id="pay_late_1",
        signature="signed",
    )
    await db_session.commit()

    assert await _rows(db_session, tenant) == [
        (None, "cancelled"),
        (paid.razorpay_subscription_id, "active"),
    ]


PASSWORD = "TrialTest!2026x"


async def _member(client, db_session, tenant_id, role: str) -> dict[str, str]:
    """A signed-in member of a workspace that has never had a subscription."""
    slug = await db_session.scalar(text("SELECT slug FROM tenants WHERE id = :t"), {"t": str(tenant_id)})
    email = f"{role}-{uuid.uuid4().hex[:8]}@trial.example.com"
    await db_session.execute(
        text(
            "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
            "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Trial tester', :role, "
            "'fashion', TRUE)"
        ),
        {
            "id": str(uuid.uuid4()),
            "t": str(tenant_id),
            "e": email,
            "h": hash_password(PASSWORD, get_settings()),
            "role": role,
        },
    )
    await db_session.commit()
    r = await client.post(
        "/api/v1/auth/dev-login", json={"email": email, "password": PASSWORD, "tenant_slug": slug}
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def test_an_owner_starts_the_trial_and_the_workspace_opens(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "owner")
    assert (await client.get("/api/v1/products", headers=headers)).status_code == 402

    r = await client.post("/api/v1/billing/trial", headers=headers)
    assert r.status_code == 201, r.text
    body = r.json()
    assert (body["plan_id"], body["status"], body["is_free_trial"], body["razorpay_subscription_id"]) == (
        "growth_monthly",
        "trialing",
        True,
        None,
    )

    assert (await client.get("/api/v1/products", headers=headers)).status_code == 200
    current = (await client.get("/api/v1/billing/subscription", headers=headers)).json()
    assert current["id"] == body["id"]
    assert current["is_free_trial"] is True
    audited = await db_session.scalar(
        text("SELECT count(*) FROM audit_log WHERE tenant_id = :t AND action = 'billing.trial_started'"),
        {"t": str(tenant)},
    )
    assert audited == 1


async def test_the_trial_cannot_be_started_twice(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "owner")
    assert (await client.post("/api/v1/billing/trial", headers=headers)).status_code == 201
    again = await client.post("/api/v1/billing/trial", headers=headers)
    assert again.status_code == 409
    assert again.json()["detail"] == "This workspace has already used its free trial."


async def test_only_owners_and_admins_start_the_trial(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "viewer")
    assert (await client.post("/api/v1/billing/trial", headers=headers)).status_code == 403


async def test_billing_reads_the_trial_through_an_abandoned_checkout(client, db_session, make_tenant) -> None:
    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "admin")
    trial = (await client.post("/api/v1/billing/trial", headers=headers)).json()
    db_session.add(_pending(tenant))
    await db_session.commit()

    current = (await client.get("/api/v1/billing/subscription", headers=headers)).json()
    usage = (await client.get("/api/v1/billing/usage", headers=headers)).json()
    assert current["id"] == trial["id"]
    assert usage["period_end"] == current["current_period_end"]
