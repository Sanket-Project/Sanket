"""The console Overview (spec §10.2)."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

from app.services.admin.overview import (
    JobCounts,
    customer_job_counts,
    job_counts,
    mrr_cents,
    signups_by_day,
)
from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)

NOW = datetime(2026, 12, 18, 9, 30, tzinfo=UTC)


def _job(status: str, *, kind: str = "forecast", hours_ago: float = 1, stale: bool = False) -> dict:
    at = NOW - timedelta(hours=hours_ago)
    return {
        "job_id": uuid.uuid4(),
        "tenant_id": uuid.uuid4(),
        "kind": kind,
        "status": status,
        "created_at": at,
        "started_at": None,
        "updated_at": None,
        "completed_at": at if status in ("completed", "failed", "succeeded") else None,
        "attempt": None,
        "horizon_weeks": 12,
        "error_code": None,
        "trigger_source": None,
        "stale": stale,
    }


def _sub(
    status: str, price: int, *, interval: str = "month", end_days: int = 20, current: bool = True
) -> dict:
    return {
        "tenant_id": uuid.uuid4(),
        "status": status,
        "plan_price_cents": price,
        "billing_interval": interval,
        "current_period_end": NOW + timedelta(days=end_days),
        "is_current": current,
    }


def test_signups_have_thirty_utc_days_with_true_zeros():
    created = [
        NOW,
        NOW - timedelta(hours=9, minutes=31),  # 23:59 UTC yesterday
        NOW - timedelta(days=29),
        NOW - timedelta(days=30),  # outside the window
    ]
    days = signups_by_day(created, NOW)
    assert len(days) == 30
    assert days[0][0] == date(2026, 11, 19)
    assert days[-1] == (date(2026, 12, 18), 1)
    assert days[-2] == (date(2026, 12, 17), 1)
    assert days[0] == (date(2026, 11, 19), 1)
    assert sum(count for _, count in days) == 3
    assert days[10][1] == 0


def test_job_counts_flag_truncation():
    assert job_counts([_job("failed")] * 500, NOW).truncated is True
    assert job_counts([_job("failed")] * 499, NOW).truncated is False


def test_customer_job_counts_keep_the_cap_of_the_whole_read():
    # The read stopped at its 500-row cap; one of those rows is a sandbox's. The
    # customers' counts are still a lower bound, so the flag must survive the filter.
    customer = uuid.uuid4()
    rows = [{**_job("failed"), "tenant_id": customer} for _ in range(499)]
    rows.append({**_job("failed"), "tenant_id": uuid.uuid4()})
    counts = customer_job_counts(rows, {customer}, NOW)
    assert counts.failed_24h == 499
    assert counts.truncated is True
    assert customer_job_counts(rows[:-1], {customer}, NOW).truncated is False


def test_job_counts_by_status_kind_and_day():
    rows = [
        _job("pending"),
        _job("queued", kind="model_evaluate"),
        _job("running", stale=True),
        _job("failed", hours_ago=2),
        _job("failed", hours_ago=30),
        _job("completed", hours_ago=1),
        _job("completed", hours_ago=10),  # 23:30 yesterday
        _job("completed", kind="hybrid", hours_ago=2),
    ]
    assert job_counts(rows, NOW) == JobCounts(
        pending=3, stale=1, failed_24h=1, forecast_today=4, hybrid_today=1, truncated=False
    )


def test_mrr_counts_priced_active_plans_only():
    subs = [
        _sub("active", 1_00_000),
        _sub("active", 12_00_000, interval="year"),
        _sub("trialing", 5_00_000),
        _sub("active", 0),
        _sub("active", 3_00_000, end_days=-1),
        _sub("active", 7_00_000, current=False),
    ]
    assert mrr_cents(subs, NOW) == (2_00_000, 2)


async def test_overview_endpoint(
    platform_client, platform_operator_headers, seed_customer, operator_tenant
):
    operator_id, headers = await platform_operator_headers()
    assert (await platform_client.post("/api/v1/admin/session", headers=headers)).status_code == 200
    soon = await seed_customer(subscription="trialing", period_end_days=3)
    later = await seed_customer(subscription="trialing", period_end_days=10)
    overdue = await seed_customer(subscription="past_due")
    await seed_customer(kind="internal")
    contract = await seed_customer(contract_reference="PO-CANARY-7")
    broken = await seed_customer(integration_status="error")

    response = await platform_client.get("/api/v1/admin/overview", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["observed_at"]

    ending = {row["tenant_id"] for row in body["trials_ending_7d"]}
    assert str(soon.tenant_id) in ending
    assert str(later.tenant_id) not in ending
    due = {row["tenant_id"]: row for row in body["past_due"]}
    assert due[str(overdue.tenant_id)]["slug"] == overdue.slug
    assert due[str(overdue.tenant_id)]["due_at"]

    listed = await platform_client.get(
        "/api/v1/admin/tenants", headers=headers, params={"page_size": 1}
    )
    assert body["customers"]["total"] == listed.json()["total"]
    assert body["not_counted"]["internal"] >= 1
    assert body["customers"]["on_trial"] >= 2
    assert set(body["activity"]) == {"last_7d", "last_30d", "dormant", "never"}
    assert set(body["models"]) == {"promoted", "native", "none"}
    assert len(body["signups_30d"]) == 30
    assert body["signups_30d"][-1]["count"] >= 6
    assert body["mrr"]["currency"] == "INR"

    contracts = {row["tenant_id"]: row for row in body["manual_contracts"]}
    assert contracts[str(contract.tenant_id)]["contract_reference"] == "PO-CANARY-7"
    assert body["integrations_in_error_total"] >= 1
    assert len(body["integrations_in_error"]) <= 10
    assert any(r["tenant_id"] == str(broken.tenant_id) for r in body["integrations_in_error"]) or (
        body["integrations_in_error_total"] > 10
    )

    assert [c["key"] for c in body["health_strip"]][0] == "api"
    assert len(body["platform_events"]) <= 20
    sign_ins = [
        e
        for e in body["platform_events"]
        if e["action"] == "platform.console.sign_in" and e["actor_user_id"] == str(operator_id)
    ]
    assert len(sign_ins) == 1
    assert len(body["customer_actions"]) <= 20
    assert str(operator_tenant) not in {r["tenant_id"] for r in body["customer_actions"]}


async def test_overview_without_read_role_is_503(client, operator_headers):
    _, headers = await operator_headers()
    response = await client.get("/api/v1/admin/overview", headers=headers)
    assert response.status_code == 503
