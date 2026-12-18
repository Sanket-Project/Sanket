"""The customer directory: badges, population rules, filters and sorts (spec §10.1, §10.3).

Pure tests on the read functions' row shapes; no database.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from app.services.admin.tenants import (
    BADGE_LABEL,
    REASON_TEXT,
    SORTS,
    HealthBadge,
    activity_bucket,
    build_directory,
    filter_rows,
    health_badge,
    is_entitled,
    model_status,
    sort_rows,
)

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)


def _tenant(name: str = "Acme", *, kind: str = "customer", **extra) -> dict:
    tid = extra.pop("tenant_id", uuid.uuid4())
    return {
        "tenant_id": tid,
        "slug": name.lower().replace(" ", "-"),
        "display_name": name,
        "account_kind": kind,
        "industry": "fashion",
        "status": "active",
        "tier": "growth",
        "created_at": NOW - timedelta(days=40),
        "trial_ends_at": None,
        "contract_ends_at": None,
        "max_skus": 100,
        "max_users": 5,
        "onboarding_status": "complete",
        "onboarding_completed_at": None,
        **extra,
    }


def _stats(tid, **extra) -> dict:
    return {
        "tenant_id": tid,
        "users_active": 2,
        "users_total": 2,
        "last_login_at": NOW - timedelta(days=1),
        "pending_invites": 0,
        "active_skus": 10,
        "products": 10,
        "active_locations": 1,
        "sales_rows": 100,
        "first_sale_at": NOW - timedelta(days=300),
        "last_sale_at": NOW - timedelta(days=2),
        "last_import_at": NOW - timedelta(days=2),
        "integrations_connected": 0,
        "integrations_in_error": 0,
        **extra,
    }


def _sub(tid, status: str = "active", *, end_days: int = 20, **extra) -> dict:
    return {
        "subscription_id": uuid.uuid4(),
        "tenant_id": tid,
        "plan_id": "growth_monthly",
        "plan_name": "Growth",
        "plan_price_cents": 0,
        "billing_interval": "month",
        "status": status,
        "current_period_start": NOW - timedelta(days=10),
        "current_period_end": NOW + timedelta(days=end_days),
        "cancel_at_period_end": False,
        "cancelled_at": None,
        "created_at": NOW - timedelta(days=10),
        "contract_reference": None,
        "is_current": True,
        **extra,
    }


def _job(tid, status: str, *, hours_ago: float = 1, stale: bool = False) -> dict:
    at = NOW - timedelta(hours=hours_ago)
    return {
        "job_id": uuid.uuid4(),
        "tenant_id": tid,
        "kind": "forecast",
        "status": status,
        "created_at": at,
        "started_at": at,
        "updated_at": at,
        "completed_at": at if status in ("completed", "failed") else None,
        "attempt": 1,
        "horizon_weeks": 12,
        "error_code": None,
        "trigger_source": "user",
        "stale": stale,
    }


def _integration(tid, status: str) -> dict:
    return {
        "connection_id": uuid.uuid4(),
        "tenant_id": tid,
        "provider": "shopify",
        "status": status,
        "last_sync_at": None,
        "last_sync_status": None,
        "error_code": None,
        "status_changed_at": NOW - timedelta(hours=3),
        "created_at": NOW - timedelta(days=5),
    }


def _model(tid, *, active_version=None, last_forecast_at=None) -> dict:
    return {
        "tenant_id": tid,
        "industry": "fashion",
        "active_version": active_version,
        "last_forecast_at": last_forecast_at,
    }


def _build(tenants, *, stats=(), subscriptions=(), jobs=(), integrations=(), models=()):
    return build_directory(
        tenants=list(tenants),
        stats=list(stats),
        subscriptions=list(subscriptions),
        jobs=list(jobs),
        integrations=list(integrations),
        models=list(models),
        now=NOW,
    )


def _healthy(name: str = "Acme", **tenant_extra):
    t = _tenant(name, **tenant_extra)
    return t, _stats(t["tenant_id"]), _sub(t["tenant_id"])


def test_reason_and_badge_texts():
    assert REASON_TEXT["no_entitlement"] == "No active plan or trial"
    assert REASON_TEXT["limit_exceeded"] == "Over its SKU or seat limit"
    assert BADGE_LABEL == {"red": "Needs attention", "yellow": "Check", "green": "Healthy"}
    assert SORTS == ("health", "name", "last_login", "last_data", "last_forecast", "created")


def test_red_beats_yellow_and_lists_every_reason():
    badge = health_badge(
        integrations_in_error=1,
        failed_jobs_24h=0,
        past_due=False,
        stale_jobs=2,
        over_limit=False,
        entitled=True,
    )
    assert badge == HealthBadge("red", ("integration_error", "job_stale"))


def test_every_red_reason_is_listed_before_yellow_ones():
    badge = health_badge(
        integrations_in_error=0,
        failed_jobs_24h=1,
        past_due=True,
        stale_jobs=0,
        over_limit=True,
        entitled=False,
    )
    assert badge == HealthBadge(
        "red", ("job_failed_24h", "past_due", "limit_exceeded", "no_entitlement")
    )


def test_no_entitlement_is_yellow():
    assert not is_entitled(None, NOW)
    expired = _sub(uuid.uuid4(), "trialing", end_days=-1)
    assert not is_entitled(expired, NOW)
    assert is_entitled(_sub(uuid.uuid4(), "trialing"), NOW)
    assert not is_entitled(_sub(uuid.uuid4(), "past_due"), NOW)

    t = _tenant()
    directory = _build(
        [t],
        stats=[_stats(t["tenant_id"])],
        subscriptions=[_sub(t["tenant_id"], "trialing", end_days=-1)],
    )
    assert directory.customers[0].badge == HealthBadge("yellow", ("no_entitlement",))
    assert directory.customers[0].entitled is False


def test_at_the_limit_is_not_over():
    t, s, sub = _healthy()
    at_limit = _stats(t["tenant_id"], active_skus=100, users_active=5)
    row = _build([t], stats=[at_limit], subscriptions=[sub]).customers[0]
    assert row.badge == HealthBadge("green", ())

    over = _stats(t["tenant_id"], active_skus=101)
    assert _build([t], stats=[over], subscriptions=[sub]).customers[0].badge.reasons == (
        "limit_exceeded",
    )

    unlimited = _tenant("Free", max_skus=None, max_users=None)
    big = _stats(unlimited["tenant_id"], active_skus=10**6, users_active=999)
    row = _build([unlimited], stats=[big], subscriptions=[_sub(unlimited["tenant_id"])]).customers[
        0
    ]
    assert row.badge.level == "green"


def test_population_separates_internal_and_sandbox():
    customer, internal, sandbox = (
        _tenant("A"),
        _tenant("B", kind="internal"),
        _tenant("C", kind="sandbox"),
    )
    operator = _tenant("Ops", kind="operator")
    directory = _build([customer, internal, sandbox, operator])
    assert [r.display_name for r in directory.customers] == ["A"]
    assert sorted(r.display_name for r in directory.others) == ["B", "C"]
    assert directory.not_counted == {"internal": 1, "sandbox": 1}


def test_model_status():
    tid = uuid.uuid4()
    assert model_status([_model(tid, active_version="v3")]) == "promoted"
    assert model_status([_model(tid, last_forecast_at=NOW)]) == "native"
    assert model_status([_model(tid)]) == "none"
    assert model_status([]) == "none"


def test_jobs_and_integrations_drive_the_badge():
    t, s, sub = _healthy()
    tid = t["tenant_id"]
    directory = _build(
        [t],
        stats=[s],
        subscriptions=[sub],
        jobs=[
            _job(tid, "failed", hours_ago=2),
            _job(tid, "failed", hours_ago=30),
            _job(tid, "pending", stale=True),
        ],
        integrations=[_integration(tid, "error"), _integration(tid, "connected")],
        models=[_model(tid, active_version="v2", last_forecast_at=NOW - timedelta(days=1))],
    )
    row = directory.customers[0]
    assert row.failed_jobs_24h == 1
    assert row.stale_jobs == 1
    assert row.integrations_in_error == 1
    assert row.badge == HealthBadge("red", ("integration_error", "job_failed_24h", "job_stale"))
    assert row.model_status == "promoted"
    assert row.last_forecast_at == NOW - timedelta(days=1)


def test_past_due_is_red():
    t = _tenant()
    row = _build(
        [t], stats=[_stats(t["tenant_id"])], subscriptions=[_sub(t["tenant_id"], "past_due")]
    ).customers[0]
    assert row.badge == HealthBadge("red", ("past_due", "no_entitlement"))
    assert row.subscription_status == "past_due"


def test_only_the_current_subscription_counts():
    t = _tenant()
    tid = t["tenant_id"]
    old = _sub(tid, "past_due", is_current=False)
    row = _build([t], stats=[_stats(tid)], subscriptions=[old, _sub(tid)]).customers[0]
    assert row.badge.level == "green"
    assert row.plan_id == "growth_monthly"


def test_filter_q_matches_name_slug_and_id():
    rows = _build(
        [_tenant("Atelier Kora"), _tenant("Northwind Pharma", industry="pharma")]
    ).customers
    assert [r.display_name for r in filter_rows(rows, q="kora", now=NOW)] == ["Atelier Kora"]
    assert [r.display_name for r in filter_rows(rows, q="NORTHWIND-PH", now=NOW)] == [
        "Northwind Pharma"
    ]
    target = rows[1]
    assert filter_rows(rows, q=str(target.tenant_id), now=NOW) == [target]
    assert filter_rows(rows, q=str(target.tenant_id)[:8], now=NOW) == []
    assert [r.display_name for r in filter_rows(rows, industry="pharma", now=NOW)] == [
        "Northwind Pharma"
    ]


def test_filter_by_health_plan_status_and_activity():
    healthy, s, sub = _healthy("Green Co")
    bare = _tenant("Bare Co", status="trial")
    rows = _build([healthy, bare], stats=[s], subscriptions=[sub]).customers
    assert [r.display_name for r in filter_rows(rows, health="yellow", now=NOW)] == ["Bare Co"]
    assert [r.display_name for r in filter_rows(rows, plan="growth_monthly", now=NOW)] == [
        "Green Co"
    ]
    assert [r.display_name for r in filter_rows(rows, status="trial", now=NOW)] == ["Bare Co"]
    assert [r.display_name for r in filter_rows(rows, activity="never", now=NOW)] == ["Bare Co"]
    assert [r.display_name for r in filter_rows(rows, activity="7d", now=NOW)] == ["Green Co"]


def test_activity_bucket_edges():
    assert activity_bucket(NOW - timedelta(days=7), NOW) == "7d"
    assert activity_bucket(NOW - timedelta(days=7, seconds=1), NOW) == "30d"
    assert activity_bucket(NOW - timedelta(days=30), NOW) == "30d"
    assert activity_bucket(NOW - timedelta(days=31), NOW) == "dormant"
    assert activity_bucket(None, NOW) == "never"


def test_health_sort_puts_red_first_then_name():
    green, gs, gsub = _healthy("alpha")
    red = _tenant("Zulu")
    yellow = _tenant("beta")
    rows = _build(
        [green, red, yellow],
        stats=[gs, _stats(red["tenant_id"]), _stats(yellow["tenant_id"])],
        subscriptions=[gsub, _sub(red["tenant_id"], "past_due")],
    ).customers
    assert [r.display_name for r in sort_rows(rows, "health")] == ["Zulu", "beta", "alpha"]
    assert [r.display_name for r in sort_rows(rows, "name")] == ["alpha", "beta", "Zulu"]


def test_date_sorts_put_newest_first_and_nulls_last():
    recent, rs, rsub = _healthy("Recent")
    old = _tenant("Old")
    never = _tenant("Never")
    rows = _build(
        [old, never, recent],
        stats=[rs, _stats(old["tenant_id"], last_login_at=NOW - timedelta(days=60))],
        subscriptions=[rsub],
    ).customers
    assert [r.display_name for r in sort_rows(rows, "last_login")] == ["Recent", "Old", "Never"]


def test_bare_tenant_builds_a_row():
    t = _tenant("Brand New", created_at=NOW, onboarding_status=None)
    row = _build([t]).customers[0]
    assert row.users_active is None
    assert row.active_skus is None
    assert row.last_sale_at is None
    assert row.last_login_at is None
    assert row.last_forecast_at is None
    assert row.plan_id is None
    assert row.subscription_status is None
    assert row.model_status == "none"
    assert row.badge == HealthBadge("yellow", ("no_entitlement",))
