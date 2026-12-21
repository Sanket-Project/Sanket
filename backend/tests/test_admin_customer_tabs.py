"""The ungated customer tabs: users, data, integrations, signals and activity (spec §9, §10)."""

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


def _url(tenant_id, tab: str) -> str:
    return f"/api/v1/admin/tenants/{tenant_id}/{tab}"


async def test_users_tab_lists_members_and_pending_invites_only_for_the_tenant(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers("support")
    a = await seed_customer(pending_invite=True, users=2)
    b = await seed_customer(pending_invite=True)

    response = await platform_client.get(_url(a.tenant_id, "users"), headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    emails = {m["email"] for m in body["members"]}
    assert a.owner_email in emails
    assert len(body["members"]) == 2
    assert b.owner_email not in emails
    owner = next(m for m in body["members"] if m["user_id"] == str(a.owner_user_id))
    assert set(owner) == {
        "user_id",
        "email",
        "full_name",
        "role",
        "is_active",
        "last_login_at",
        "created_at",
    }
    assert len(body["pending_invites"]) == 1
    invite = body["pending_invites"][0]
    assert set(invite) == {"invite_id", "email", "role", "invitee_name", "expires_at", "created_at"}
    assert invite["email"].endswith(a.slug.removeprefix("seed-") + "@customer-example.com")
    assert "token_hash" not in response.text
    assert "password_hash" not in response.text


async def test_data_tab_counts_and_dates(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers()
    customer = await seed_customer(skus=2, sales_weeks=4)
    response = await platform_client.get(_url(customer.tenant_id, "data"), headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["active_skus"] == 2
    assert body["products"] == 2
    assert body["sales_rows"] == 8
    assert body["weeks_covered"] == 4
    assert body["first_sale_at"]
    assert body["last_sale_at"]
    assert body["last_import_at"]
    assert set(body["quality"]) == {"score", "grade", "critical", "warnings", "issues_found"}
    assert body["quality_unavailable_reason"] is None
    assert "CANARY-SKU-NAME" not in response.text
    assert "SKU-0" not in response.text


async def test_empty_tenant_coverage(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers()
    customer = await seed_customer()
    body = (await platform_client.get(_url(customer.tenant_id, "data"), headers=headers)).json()
    assert body["active_skus"] == 0
    assert body["products"] == 0
    assert body["active_locations"] == 0
    assert body["sales_rows"] == 0
    assert body["first_sale_at"] is None
    assert body["last_sale_at"] is None
    assert body["weeks_covered"] is None
    assert body["last_import_at"] is None
    assert body["quality"] is not None


async def test_quality_failure_is_reported_not_raised(
    platform_client, platform_operator_headers, seed_customer, monkeypatch
):
    from app.services import data_quality_audit

    async def boom(*args, **kwargs):
        raise RuntimeError("canary")

    monkeypatch.setattr(data_quality_audit, "audit", boom)
    _, headers = await platform_operator_headers()
    customer = await seed_customer(skus=1)
    response = await platform_client.get(_url(customer.tenant_id, "data"), headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["quality"] is None
    assert body["quality_unavailable_reason"] == "Data quality could not be checked: RuntimeError"
    assert body["active_skus"] == 1


async def test_integrations_tab_shows_codes_not_text(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    customer = await seed_customer(integration_status="error")
    response = await platform_client.get(_url(customer.tenant_id, "integrations"), headers=headers)
    assert response.status_code == 200, response.text
    [connection] = response.json()
    assert connection["connection_id"] == str(customer.connection_id)
    assert connection["status"] == "error"
    assert connection["error_code"] == "auth_expired"
    assert connection["has_error_detail"] is True
    assert "CANARY-ERROR-TEXT" not in response.text
    assert "error_message" not in response.text
    assert "CANARY-TOKEN" not in response.text


async def test_signals_tab_groups_by_type_and_status(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    _, headers = await platform_operator_headers()
    customer = await seed_customer(signals=3)
    await db_session.execute(
        text(
            "UPDATE external_signals SET created_at = now() - interval '40 days' "
            "WHERE tenant_id = :t AND source_name = 'Seeded source 2'"
        ),
        {"t": customer.tenant_id},
    )
    await db_session.commit()
    response = await platform_client.get(_url(customer.tenant_id, "signals"), headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    assert body["last_30d"] == 2
    assert body["last_arrival_at"]
    assert body["by_type"] == [{"signal_type": "weather", "status": "pending", "count": 3}]


async def test_audit_tab_has_no_values(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers()
    customer = await seed_customer(skus=1)
    response = await platform_client.get(_url(customer.tenant_id, "audit"), headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    assert body["page"] == 1
    assert body["page_size"] == 25
    [item] = body["items"]
    assert item["audit_id"] == customer.audit_id
    assert item["action"] == "import.confirmed"
    assert item["user_email"] == customer.owner_email
    assert item["has_values"] is True
    assert "old_value" not in response.text
    assert "new_value" not in response.text

    other = await platform_client.get(
        _url(customer.tenant_id, "audit"), headers=headers, params={"action": "billing"}
    )
    assert other.json() == {"items": [], "total": 0, "page": 1, "page_size": 25}
    prefix = await platform_client.get(
        _url(customer.tenant_id, "audit"), headers=headers, params={"action": "import"}
    )
    assert prefix.json()["total"] == 1
    bad = await platform_client.get(
        _url(customer.tenant_id, "audit"), headers=headers, params={"page_size": 101}
    )
    assert bad.status_code == 422


async def test_tabs_are_404_for_unknown_and_operator_tenants(
    platform_client, platform_operator_headers, operator_tenant
):
    _, headers = await platform_operator_headers()
    for tenant_id in (uuid.uuid4(), operator_tenant):
        for tab in ("users", "data", "integrations", "signals", "audit"):
            response = await platform_client.get(_url(tenant_id, tab), headers=headers)
            assert response.status_code == 404, (tenant_id, tab)
            assert response.json() == {"detail": "Not Found"}
