"""Reads that show customer content need the caller's own support session (spec §6.2) 🔒."""

from __future__ import annotations

from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)

REASON = "Checking the customer's import problem they reported"
REFUSAL = {"detail": "A support session is required", "code": "support_session_required"}


def _gated(customer) -> list[str]:
    base = f"/api/v1/admin/tenants/{customer.tenant_id}"
    return [
        f"{base}/data/quality",
        f"{base}/data/skus",
        f"{base}/data/imports",
        f"{base}/integrations/{customer.connection_id}/error",
        f"{base}/audit/{customer.audit_id}",
    ]


async def _open(client, headers, tenant_id) -> None:
    response = await client.post(
        f"/api/v1/admin/tenants/{tenant_id}/support-sessions",
        headers=headers,
        json={"reason": REASON},
    )
    assert response.status_code == 201, response.text


async def test_every_gated_route_needs_a_session(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    customer = await seed_customer(skus=2, integration_status="error")
    for url in _gated(customer):
        response = await platform_client.get(url, headers=headers)
        assert response.status_code == 403, url
        assert response.json() == REFUSAL, url
        assert "CANARY" not in response.text


async def test_gated_routes_show_contents_with_a_session(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers("support")
    customer = await seed_customer(skus=2, sales_weeks=1, integration_status="error")
    await _open(platform_client, headers, customer.tenant_id)
    quality_url, skus_url, imports_url, error_url, audit_url = _gated(customer)

    quality = await platform_client.get(quality_url, headers=headers)
    assert quality.status_code == 200, quality.text
    assert {"health_score", "grade", "findings", "issues_found"} <= set(quality.json())

    skus = await platform_client.get(skus_url, headers=headers)
    assert skus.status_code == 200, skus.text
    assert skus.json()["total"] == 2
    assert "CANARY-SKU-NAME-0" in skus.text
    assert set(skus.json()["items"][0]) == {
        "sku_id",
        "sku_code",
        "product_name",
        "category",
        "is_active",
        "created_at",
    }
    one = await platform_client.get(skus_url, headers=headers, params={"q": "name-1"})
    assert [i["product_name"] for i in one.json()["items"]] == ["CANARY-SKU-NAME-1"]
    by_code = await platform_client.get(skus_url, headers=headers, params={"q": "sku-0"})
    assert [i["sku_code"] for i in by_code.json()["items"]] == ["SKU-0"]
    paged = await platform_client.get(skus_url, headers=headers, params={"page_size": 1, "page": 2})
    assert paged.json()["total"] == 2
    assert len(paged.json()["items"]) == 1

    imports = await platform_client.get(imports_url, headers=headers)
    assert imports.status_code == 200, imports.text
    [item] = imports.json()["items"]
    assert item["audit_id"] == customer.audit_id
    assert item["action"] == "import.confirmed"
    assert item["user_email"] == customer.owner_email
    assert isinstance(item["detail"], dict)
    assert imports.json()["total"] == 1

    error = await platform_client.get(error_url, headers=headers)
    assert error.status_code == 200, error.text
    assert error.json()["error_message"] == "CANARY-ERROR-TEXT"
    assert error.json()["error_code"] == "auth_expired"
    assert "CANARY-TOKEN" not in error.text

    audit = await platform_client.get(audit_url, headers=headers)
    assert audit.status_code == 200, audit.text
    assert audit.json()["audit_id"] == customer.audit_id
    assert audit.json()["new_value"] is not None
    assert audit.json()["user_email"] == customer.owner_email


async def test_nested_ids_from_another_tenant_are_404(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    a = await seed_customer(skus=1, integration_status="error")
    b = await seed_customer(skus=1, integration_status="error")
    await _open(platform_client, headers, a.tenant_id)
    base = f"/api/v1/admin/tenants/{a.tenant_id}"
    for url in (
        f"{base}/integrations/{b.connection_id}/error",
        f"{base}/audit/{b.audit_id}",
        f"{base}/audit/999999999",
    ):
        response = await platform_client.get(url, headers=headers)
        assert response.status_code == 404, url
        assert response.json() == {"detail": "Not Found"}
        assert "CANARY" not in response.text
    assert (
        await platform_client.get(f"{base}/audit/not-a-number", headers=headers)
    ).status_code == 422


async def test_gated_decisions_audited(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    from sqlalchemy import text

    actor, headers = await platform_operator_headers()
    customer = await seed_customer(skus=1)
    url = _gated(customer)[1]
    assert (await platform_client.get(url, headers=headers)).status_code == 403
    await _open(platform_client, headers, customer.tenant_id)
    assert (await platform_client.get(url, headers=headers)).status_code == 200
    events = await db_session.scalars(
        text(
            "SELECT outcome FROM platform_audit_events WHERE action='platform.support.read' AND actor_user_id=:u AND tenant_id=:t ORDER BY id"
        ),
        {"u": actor, "t": customer.tenant_id},
    )
    assert list(events) == ["denied", "success"]
