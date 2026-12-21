"""GET /admin/search: one box for workspaces and people, audited (spec §9)."""

from __future__ import annotations

from sqlalchemy import text

from app.config import get_settings
from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)

URL = "/api/v1/admin/search"


async def test_search_finds_tenant_and_user_and_is_audited(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    operator_id, headers = await platform_operator_headers("support")
    customer = await seed_customer()
    fragment = customer.slug.removeprefix("seed-")

    response = await platform_client.get(URL, headers=headers, params={"q": fragment})
    assert response.status_code == 200, response.text
    tenants = [r for r in response.json()["results"] if r["kind"] == "tenant"]
    assert tenants == [
        {
            "kind": "tenant",
            "id": str(customer.tenant_id),
            "tenant_id": str(customer.tenant_id),
            "label": customer.display_name,
            "secondary": customer.slug,
            "href": f"/admin/customers/{customer.tenant_id}",
        }
    ]

    email_fragment = customer.owner_email.split("@")[0]
    people = await platform_client.get(URL, headers=headers, params={"q": email_fragment})
    users = [r for r in people.json()["results"] if r["kind"] == "user"]
    assert [u["id"] for u in users] == [str(customer.owner_user_id)]
    assert users[0]["href"] == f"/admin/customers/{customer.tenant_id}/users"

    logged = (
        await db_session.execute(
            text(
                "SELECT detail, target_type FROM platform_audit_events "
                "WHERE action = 'platform.search' AND actor_user_id = :a ORDER BY id"
            ),
            {"a": operator_id},
        )
    ).all()
    assert [(row.detail, row.target_type) for row in logged] == [
        ({"query_length": len(fragment), "results": len(response.json()["results"])}, "search"),
        ({"query_length": len(email_fragment), "results": len(people.json()["results"])}, "search"),
    ]
    customer_rows = await db_session.scalar(
        text("SELECT count(*) FROM audit_log WHERE action = 'platform.search'")
    )
    assert customer_rows == 0


async def test_search_needs_two_characters(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()
    assert (await platform_client.get(URL, headers=headers, params={"q": "a"})).status_code == 422
    assert (await platform_client.get(URL, headers=headers)).status_code == 422
    too_long = {"q": "x" * 101}
    assert (await platform_client.get(URL, headers=headers, params=too_long)).status_code == 422


async def test_search_never_returns_the_operator_workspace(
    platform_client, platform_operator_headers, operator_tenant
):
    _, headers = await platform_operator_headers()
    slug = get_settings().platform_operator_tenant_slug
    for q in (slug, str(operator_tenant), "sanket-ops.com"):
        response = await platform_client.get(URL, headers=headers, params={"q": q})
        assert response.status_code == 200
        assert all(r["tenant_id"] != str(operator_tenant) for r in response.json()["results"]), q


async def test_search_without_read_role_is_503(client, operator_headers):
    _, headers = await operator_headers()
    response = await client.get(URL, headers=headers, params={"q": "seed"})
    assert response.status_code == 503
