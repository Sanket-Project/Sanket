"""Computed notifications for the console bell, and fresh reads on demand."""

from __future__ import annotations

import dataclasses
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from app.core import platform_authz
from app.schemas.admin import OverviewOut
from app.services.admin import platform_read
from app.services.admin.health import Component
from app.services.admin.notifications import Notification, compute_notifications
from app.services.admin.tenants import CustomerRow, Directory, HealthBadge
from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_db,
    platform_operator_headers,
    seed_customer,
)

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)

_BASE = CustomerRow(
    tenant_id=uuid.uuid4(),
    slug="base",
    display_name="Base",
    account_kind="customer",
    industry="fashion",
    status="active",
    created_at=NOW,
    onboarding_status=None,
    plan_id=None,
    plan_name=None,
    subscription_status="active",
    period_end=None,
    entitled=True,
    users_active=1,
    max_users=5,
    active_skus=1,
    max_skus=10,
    last_login_at=NOW,
    last_sale_at=None,
    last_forecast_at=None,
    model_status="none",
    badge=HealthBadge("green", ()),
    integrations_in_error=0,
    failed_jobs_24h=0,
    stale_jobs=0,
)


def _row(name: str, **changes) -> CustomerRow:
    return dataclasses.replace(
        _BASE, tenant_id=uuid.uuid4(), slug=name.lower(), display_name=name, **changes
    )


def _overview(**fields) -> OverviewOut:
    base = {
        "observed_at": NOW,
        "customers": {"total": 0, "active": 0, "on_trial": 0, "suspended": 0, "archived": 0},
        "not_counted": {"internal": 0, "sandbox": 0},
        "signups_30d": [],
        "trials_ending_7d": [],
        "past_due": [],
        "mrr": {"amount_cents": 0, "currency": "INR", "subscriptions_counted": 0},
        "manual_contracts": [],
        "cancellations_this_month": 0,
        "activity": {"last_7d": 0, "last_30d": 0, "dormant": 0, "never": 0},
        "forecast_runs_today": {"forecast": 0, "hybrid": 0},
        "failed_runs_24h": 0,
        "jobs": {"pending": 0, "stale": 0},
        "jobs_truncated": False,
        "models": {"promoted": 0, "native": 0, "none": 0},
        "integrations_in_error": [],
        "integrations_in_error_total": 0,
        "health_strip": [],
        "platform_events": [],
        "customer_actions": [],
    }
    return OverviewOut.model_validate({**base, **fields})


def _component(key: str, name: str, status: str) -> Component:
    return Component(key, name, status, "", None, NOW)  # type: ignore[arg-type]


def test_notifications_order_and_titles():
    failing = _row("Kora", failed_jobs_24h=2)
    stuck = _row("Mill", stale_jobs=1)
    once = _row("Loom", failed_jobs_24h=1)
    broken = _row("Weave")
    overdue = _row("Thread")
    trial = _row("Bolt")
    directory = Directory(
        customers=[failing, stuck, once, broken, overdue, trial],
        others=[],
        not_counted={"internal": 0, "sandbox": 0},
    )
    overview = _overview(
        integrations_in_error=[
            {
                "tenant_id": broken.tenant_id,
                "display_name": "Weave",
                "provider": "shopify",
                "error_code": "auth_expired",
                "since": datetime(2026, 12, 3, 8, 0, tzinfo=UTC),
            }
        ],
        integrations_in_error_total=1,
        past_due=[
            {
                "tenant_id": overdue.tenant_id,
                "display_name": "Thread",
                "slug": "thread",
                "due_at": NOW - timedelta(days=2),
            }
        ],
        trials_ending_7d=[
            {
                "tenant_id": trial.tenant_id,
                "display_name": "Bolt",
                "slug": "bolt",
                "due_at": datetime(2026, 12, 21, 0, 0, tzinfo=UTC),
            }
        ],
    )
    health = [
        _component("ml", "ML service", "down"),
        _component("redis", "Redis", "degraded"),
        _component("smtp", "Email (SMTP)", "not_configured"),
        _component("api", "API", "ok"),
    ]
    items = compute_notifications(directory, overview, health, NOW)

    assert [n.severity for n in items] == ["critical"] + ["warning"] * 5 + ["info"] * 2
    titles = {n.title: n for n in items}
    assert titles["ML service is down"].href == "/admin/health"
    assert titles["Redis needs a look"].severity == "info"
    assert titles["Weave: shopify has been in error since 3 Dec"].href == (
        f"/admin/customers/{broken.tenant_id}/integrations"
    )
    assert titles["Kora: 2 jobs failed in the last 24 hours"].href == (
        f"/admin/customers/{failing.tenant_id}"
    )
    assert "Loom: 1 job failed in the last 24 hours" in titles
    assert "Mill: a job is stuck" in titles
    assert "Thread: payment is past due" in titles
    assert titles["Bolt: trial ends 21 Dec"].severity == "info"
    assert not any("Email" in t or "API" in t for t in titles)

    warnings = [n for n in items if n.severity == "warning"]
    dated = [n.occurred_at for n in warnings if n.occurred_at is not None]
    assert dated == sorted(dated, reverse=True)
    assert warnings[-1].occurred_at is None


def test_notification_ids_are_stable_within_a_day():
    row = _row("Kora", stale_jobs=1)
    directory = Directory(customers=[row], others=[], not_counted={"internal": 0, "sandbox": 0})
    first = compute_notifications(directory, _overview(), [], NOW)
    again = compute_notifications(directory, _overview(), [], NOW + timedelta(hours=3))
    tomorrow = compute_notifications(directory, _overview(), [], NOW + timedelta(days=1))
    assert isinstance(first[0], Notification)
    assert len(first[0].id) == 16
    int(first[0].id, 16)
    assert first[0].id == again[0].id
    assert first[0].id != tomorrow[0].id


def test_notifications_keep_fifty():
    rows = [_row(f"T{i}", stale_jobs=1) for i in range(60)]
    directory = Directory(customers=rows, others=[], not_counted={"internal": 0, "sandbox": 0})
    assert len(compute_notifications(directory, _overview(), [], NOW)) == 50


async def test_notifications_endpoint(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers("support")
    overdue = await seed_customer(subscription="past_due")
    broken = await seed_customer(integration_status="error")

    response = await platform_client.get("/api/v1/admin/notifications", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["observed_at"]
    titles = {item["title"]: item for item in body["items"]}
    assert f"{overdue.display_name}: payment is past due" in titles
    assert any(
        t.startswith(f"{broken.display_name}: ") and "has been in error since" in t for t in titles
    )
    assert body["attention"] == sum(
        1 for item in body["items"] if item["severity"] in ("critical", "warning")
    )
    assert body["attention"] >= 2
    assert {"id", "severity", "title", "href", "occurred_at"} == set(body["items"][0])


async def test_notifications_read_fresh(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers()
    await platform_client.get("/api/v1/admin/notifications", headers=headers)
    late = await seed_customer(subscription="past_due")
    body = (await platform_client.get("/api/v1/admin/notifications", headers=headers)).json()
    assert f"{late.display_name}: payment is past due" in {i["title"] for i in body["items"]}


def _principal() -> platform_authz.PlatformPrincipal:
    return platform_authz.PlatformPrincipal(
        user_id=uuid.uuid4(),
        tenant_id=uuid.uuid4(),
        email="ops@sanket-ops.com",
        full_name="Ops",
        role="support",
        mfa_required=False,
        mfa_satisfied=True,
        issued_by=platform_authz._ISSUED,
    )


async def test_max_age_zero_bypasses_the_cache(platform_db, make_tenant):
    platform_read.clear_cache()
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(db=platform_db, platform_read_problems=[]))
    )
    first = await platform_read.call(request, _principal(), "tenants")
    tenant_id = await make_tenant()
    assert await platform_read.call(request, _principal(), "tenants") is first

    fresh = await platform_read.call(request, _principal(), "tenants", max_age_s=0)
    assert fresh is not first
    assert any(row["tenant_id"] == tenant_id for row in fresh.rows)
    assert await platform_read.call(request, _principal(), "tenants") is fresh
