"""GET /admin/tenants: the customer list (spec §9, §10.3)."""

from __future__ import annotations

from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)

URL = "/api/v1/admin/tenants"


async def _all_items(client, headers, **params) -> tuple[list[dict], dict]:
    """Every row across pages; the shared test database holds other tests' workspaces too."""
    items: list[dict] = []
    page = 1
    while True:
        response = await client.get(
            URL, headers=headers, params={**params, "page": page, "page_size": 100}
        )
        assert response.status_code == 200, response.text
        body = response.json()
        items.extend(body["items"])
        if page * 100 >= body["total"]:
            return items, body
        page += 1


async def test_list_orders_red_first_and_separates_internal(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers("support")
    red = await seed_customer(integration_status="error")
    green = await seed_customer()
    internal = await seed_customer(kind="internal")

    items, body = await _all_items(platform_client, headers)
    ids = [row["tenant_id"] for row in items]
    assert ids.index(str(red.tenant_id)) < ids.index(str(green.tenant_id))
    assert str(internal.tenant_id) not in ids
    assert body["not_counted"]["internal"] >= 1
    assert body["observed_at"]

    red_row = items[ids.index(str(red.tenant_id))]
    assert red_row["badge"]["level"] == "red"
    assert red_row["badge"]["label"] == "Needs attention"
    assert red_row["badge"]["reasons"] == [
        {"code": "integration_error", "text": "An integration is in error"}
    ]
    green_row = items[ids.index(str(green.tenant_id))]
    assert green_row["badge"] == {"level": "green", "label": "Healthy", "reasons": []}
    assert green_row["slug"] == green.slug
    assert green_row["plan_id"]
    assert green_row["model_status"] == "none"


async def test_kind_internal_lists_internal(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    internal = await seed_customer(kind="internal")
    sandbox = await seed_customer(kind="sandbox_like")
    customer = await seed_customer()

    internal_ids = {
        r["tenant_id"] for r in (await _all_items(platform_client, headers, kind="internal"))[0]
    }
    sandbox_ids = {
        r["tenant_id"] for r in (await _all_items(platform_client, headers, kind="sandbox"))[0]
    }
    assert str(internal.tenant_id) in internal_ids
    assert str(sandbox.tenant_id) not in internal_ids
    assert str(customer.tenant_id) not in internal_ids
    assert str(sandbox.tenant_id) in sandbox_ids
    assert str(internal.tenant_id) not in sandbox_ids


async def test_filters_and_paging(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers()
    red = await seed_customer(failed_job=True)

    response = await platform_client.get(
        URL, headers=headers, params={"health": "red", "q": red.slug, "page_size": 1}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    assert body["page"] == 1
    assert body["page_size"] == 1
    assert [r["tenant_id"] for r in body["items"]] == [str(red.tenant_id)]
    assert body["items"][0]["failed_jobs_24h"] == 1

    second = await platform_client.get(
        URL, headers=headers, params={"health": "red", "q": red.slug, "page_size": 1, "page": 2}
    )
    assert second.json()["total"] == 1
    assert second.json()["items"] == []

    green = await platform_client.get(
        URL, headers=headers, params={"health": "green", "q": red.slug}
    )
    assert green.json()["total"] == 0

    by_id = await platform_client.get(URL, headers=headers, params={"q": str(red.tenant_id)})
    assert [r["tenant_id"] for r in by_id.json()["items"]] == [str(red.tenant_id)]


async def test_sort_by_name(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers()
    await seed_customer()
    await seed_customer()
    items, _ = await _all_items(platform_client, headers, sort="name")
    names = [r["display_name"].casefold() for r in items]
    assert names == sorted(names)


async def test_bad_parameters_are_422(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()
    for params in (
        {"page_size": 101},
        {"page_size": 0},
        {"page": 0},
        {"health": "purple"},
        {"activity": "1y"},
        {"kind": "operator"},
        {"sort": "revenue"},
    ):
        response = await platform_client.get(URL, headers=headers, params=params)
        assert response.status_code == 422, params


async def test_operator_workspace_is_never_listed(
    platform_client, platform_operator_headers, operator_tenant
):
    _, headers = await platform_operator_headers()
    seen: set[str] = set()
    for kind in ("customer", "internal", "sandbox"):
        items, _ = await _all_items(platform_client, headers, kind=kind)
        seen |= {r["tenant_id"] for r in items}
    assert str(operator_tenant) not in seen


async def test_list_without_read_role_is_503_with_reason(client, operator_headers):
    _, headers = await operator_headers()
    response = await client.get(URL, headers=headers)
    assert response.status_code == 503
    assert response.json()["reason"] == "PLATFORM_DATABASE_URL is not configured"
