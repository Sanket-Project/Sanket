"""The console API harness: a live platform read role and seeded customers.

These tests prove the fixtures M2's API tests rely on: an app whose
platform engine connects as sanket_platform_read and sees every customer, and a
seed factory whose rows the read functions report.
"""

from __future__ import annotations

from app.services.admin import platform_read
from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)


async def test_platform_client_reads_across_tenants(platform_client, seed_customer):
    seeded = await seed_customer(
        subscription="past_due", integration_status="error", failed_job=True
    )
    engine = platform_client._transport.app.state.db.platform_engine
    subs = await platform_read.execute_read_only(
        engine, "SELECT * FROM sanket_platform_subscriptions()", {}
    )
    assert any(r["tenant_id"] == seeded.tenant_id and r["status"] == "past_due" for r in subs)
    jobs = await platform_read.execute_read_only(
        engine, "SELECT * FROM sanket_platform_jobs(now() - interval '1 day', 500)", {}
    )
    assert any(r["tenant_id"] == seeded.tenant_id and r["status"] == "failed" for r in jobs)


async def test_platform_operator_can_call_me(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers("support")
    assert (await platform_client.get("/api/v1/admin/me", headers=headers)).status_code == 200


async def test_seed_customer_accepts_every_fact(platform_client, seed_customer):
    seeded = await seed_customer(
        industry="pharma",
        kind="sandbox_like",
        status="trial",
        created_days_ago=40,
        users=3,
        last_login_days_ago=None,
        subscription="trialing",
        plan_price_cents=4900,
        billing_interval="year",
        period_end_days=5,
        contract_reference="PO-123",
        skus=2,
        sales_weeks=3,
        integration_status="connected",
        stale_job=True,
        pending_invite=True,
        signals=2,
    )
    assert seeded.audit_id is not None
    assert seeded.connection_id is not None
    engine = platform_client._transport.app.state.db.platform_engine
    stats = await platform_read.execute_read_only(
        engine,
        "SELECT * FROM sanket_platform_tenant_stats() WHERE tenant_id = :t",
        {"t": seeded.tenant_id},
    )
    assert stats[0]["users_active"] == 3
    assert stats[0]["active_skus"] == 2
    assert stats[0]["sales_rows"] == 6
    subs = await platform_read.execute_read_only(
        engine,
        "SELECT * FROM sanket_platform_subscriptions() WHERE tenant_id = :t",
        {"t": seeded.tenant_id},
    )
    assert subs[0]["contract_reference"] == "PO-123"
    assert subs[0]["billing_interval"] == "year"
