"""GET /admin/tenants/{id}: the customer overview tab (spec §5.5, §9)."""

from __future__ import annotations

import uuid

from sqlalchemy import text

from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)


def _url(tenant_id) -> str:
    return f"/api/v1/admin/tenants/{tenant_id}"


async def test_detail_shows_the_profile_and_summary(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers("support")
    customer = await seed_customer(industry="pharma", integration_status="error")

    response = await platform_client.get(_url(customer.tenant_id), headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    profile = body["profile"]
    assert profile["id"] == str(customer.tenant_id)
    assert profile["slug"] == customer.slug
    assert profile["display_name"] == customer.display_name
    assert profile["account_kind"] == "customer"
    assert profile["industry"] == "pharma"
    assert profile["status"] == "active"
    assert profile["tier"] == "growth"
    assert profile["created_at"]
    assert "onboarding_completed_at" in profile

    assert body["summary"]["tenant_id"] == str(customer.tenant_id)
    assert body["summary"]["badge"]["level"] == "red"
    assert body["summary_unavailable_reason"] is None
    assert body["observed_at"]
    assert body["support_session"] is None


async def test_internal_workspace_detail_has_its_summary(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    internal = await seed_customer(kind="internal")
    body = (await platform_client.get(_url(internal.tenant_id), headers=headers)).json()
    assert body["profile"]["account_kind"] == "internal"
    assert body["summary"]["tenant_id"] == str(internal.tenant_id)


async def test_detail_view_is_in_the_platform_log_only(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    operator_id, headers = await platform_operator_headers()
    customer = await seed_customer()
    assert (await platform_client.get(_url(customer.tenant_id), headers=headers)).status_code == 200

    views = (
        await db_session.execute(
            text(
                "SELECT target_type, target_id, tenant_id, outcome FROM platform_audit_events "
                "WHERE action = 'platform.tenant.view' AND actor_user_id = :a"
            ),
            {"a": operator_id},
        )
    ).all()
    assert [tuple(v) for v in views] == [
        ("tenant", str(customer.tenant_id), customer.tenant_id, "success")
    ]
    in_customer_log = await db_session.scalar(
        text("SELECT count(*) FROM audit_log WHERE tenant_id = :t AND action LIKE 'platform.%'"),
        {"t": customer.tenant_id},
    )
    assert in_customer_log == 0


async def test_operator_and_unknown_tenants_are_404(
    platform_client, platform_operator_headers, operator_tenant
):
    _, headers = await platform_operator_headers()
    for tenant_id in (operator_tenant, uuid.uuid4()):
        response = await platform_client.get(_url(tenant_id), headers=headers)
        assert response.status_code == 404
        assert response.json() == {"detail": "Not Found"}


async def test_detail_loads_without_the_read_role(client, operator_headers, seed_customer):
    _, headers = await operator_headers()
    customer = await seed_customer()
    response = await client.get(_url(customer.tenant_id), headers=headers)
    body = response.json()
    assert response.status_code == 200, response.text
    assert body["profile"]["slug"] == customer.slug
    assert body["summary"] is None
    assert body["summary_unavailable_reason"] == "PLATFORM_DATABASE_URL is not configured"
    assert body["observed_at"] is None
