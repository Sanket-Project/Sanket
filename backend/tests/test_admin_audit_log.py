"""GET /admin/audit: the platform audit log, read fresh (spec §7.1, §9)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from tests.platform_fixtures import (  # noqa: F401
    customer_headers,
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)

URL = "/api/v1/admin/audit"


async def test_new_event_is_listed_at_once(platform_client, platform_operator_headers):
    operator_id, headers = await platform_operator_headers("support")
    first = await platform_client.get(URL, headers=headers)
    assert first.status_code == 200, first.text
    assert (await platform_client.post("/api/v1/admin/session", headers=headers)).status_code == 200

    body = (await platform_client.get(URL, headers=headers)).json()
    top = body["items"][0]
    assert top["action"] == "platform.console.sign_in"
    assert top["actor_user_id"] == str(operator_id)
    assert body["observed_at"]
    assert body["page"] == 1
    assert body["page_size"] == 25
    assert body["total"] >= 1
    assert "total" not in top


async def test_filters_by_outcome_and_tenant(
    client, platform_client, platform_operator_headers, customer_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    _, customer_user, probe_headers = await customer_headers("owner")
    assert (await client.get("/api/v1/admin/me", headers=probe_headers)).status_code == 404

    denied = await platform_client.get(
        URL, headers=headers, params={"outcome": "denied", "actor": str(customer_user)}
    )
    assert denied.status_code == 200, denied.text
    items = denied.json()["items"]
    assert items
    assert {i["outcome"] for i in items} == {"denied"}
    assert {i["action"] for i in items} == {"platform.access.denied"}

    customer = await seed_customer()
    assert (
        await platform_client.get(f"/api/v1/admin/tenants/{customer.tenant_id}", headers=headers)
    ).status_code == 200
    scoped = (
        await platform_client.get(URL, headers=headers, params={"tenant": str(customer.tenant_id)})
    ).json()
    assert scoped["total"] == 1
    assert [i["action"] for i in scoped["items"]] == ["platform.tenant.view"]
    assert scoped["items"][0]["tenant_id"] == str(customer.tenant_id)

    by_prefix = (
        await platform_client.get(
            URL,
            headers=headers,
            params={"tenant": str(customer.tenant_id), "action": "platform.tenant"},
        )
    ).json()
    assert by_prefix["total"] == 1

    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    later = (
        await platform_client.get(
            URL, headers=headers, params={"tenant": str(customer.tenant_id), "from": future}
        )
    ).json()
    assert later["items"] == []
    past = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    earlier = (
        await platform_client.get(
            URL, headers=headers, params={"tenant": str(customer.tenant_id), "to": past}
        )
    ).json()
    assert earlier["items"] == []


async def test_paging_reports_total(platform_client, platform_operator_headers):
    operator_id, headers = await platform_operator_headers()
    for _ in range(3):
        await platform_client.post("/api/v1/admin/session", headers=headers)
    params = {"actor": str(operator_id), "action": "platform.console.sign_in", "page_size": 2}

    first = (await platform_client.get(URL, headers=headers, params=params)).json()
    assert first["total"] == 3
    assert len(first["items"]) == 2
    second = (await platform_client.get(URL, headers=headers, params={**params, "page": 2})).json()
    assert second["total"] == 3
    assert len(second["items"]) == 1
    assert {i["id"] for i in first["items"]}.isdisjoint({i["id"] for i in second["items"]})


async def test_bad_filters_are_422(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()
    for params in (
        {"outcome": "maybe"},
        {"actor": "not-a-uuid"},
        {"page_size": 101},
        {"page": 0},
        {"from": "yesterday"},
    ):
        assert (await platform_client.get(URL, headers=headers, params=params)).status_code == 422


async def test_audit_log_without_read_role_is_503(client, operator_headers):
    _, headers = await operator_headers()
    assert (await client.get(URL, headers=headers)).status_code == 503
