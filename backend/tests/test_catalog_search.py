"""Quick actions search: SKUs and products by code, name or external id, tenant-scoped (spec §10)."""

import uuid

from sqlalchemy import text

URL = "/api/v1/products/search"


async def _product(db_session, tenant, name, *, external_id=None, industry="fashion"):
    pid = uuid.uuid4()
    await db_session.execute(
        text(
            "INSERT INTO products (id,tenant_id,industry,name,category,status,external_id) "
            "VALUES (:p,:t,:i,:n,'Test','active',:e)"
        ),
        {"p": pid, "t": tenant, "i": industry, "n": name, "e": external_id},
    )
    return pid


async def _sku(
    db_session, tenant, product_id, code, *, external_id=None, industry="fashion", active=True
):
    await db_session.execute(
        text(
            "INSERT INTO skus (id,tenant_id,product_id,industry,sku_code,external_id,is_active) "
            "VALUES (:s,:t,:p,:i,:c,:e,:a)"
        ),
        {
            "s": uuid.uuid4(),
            "t": tenant,
            "p": product_id,
            "i": industry,
            "c": code,
            "e": external_id,
            "a": active,
        },
    )


async def test_finds_skus_by_code_product_name_and_external_id(
    client, db_session, signed_in_workspace
):
    tenant, headers = await signed_in_workspace()
    kurta = await _product(db_session, tenant, "Kurta Indigo", external_id="PRD-104")
    await _sku(db_session, tenant, kurta, "KUR-104-M")
    await _sku(db_session, tenant, kurta, "KUR-104-L", external_id="EXT-77", active=False)
    shirt = await _product(db_session, tenant, "Linen Shirt")
    await _sku(db_session, tenant, shirt, "SHT-001")
    await db_session.commit()

    by_name = (await client.get(URL, params={"q": "kurta"}, headers=headers)).json()
    assert {s["sku_code"] for s in by_name["skus"]} == {"KUR-104-M", "KUR-104-L"}
    assert {s["product_name"] for s in by_name["skus"]} == {"Kurta Indigo"}
    assert [(p["name"], p["sku_count"]) for p in by_name["products"]] == [("Kurta Indigo", 2)]

    by_code = (await client.get(URL, params={"q": "sht-0"}, headers=headers)).json()
    assert [s["sku_code"] for s in by_code["skus"]] == ["SHT-001"]

    by_external = (await client.get(URL, params={"q": "ext-77"}, headers=headers)).json()
    assert [(s["sku_code"], s["is_active"]) for s in by_external["skus"]] == [("KUR-104-L", False)]
    product_external = (await client.get(URL, params={"q": "prd-104"}, headers=headers)).json()
    assert [p["external_id"] for p in product_external["products"]] == ["PRD-104"]


async def test_exact_then_prefix_then_contains(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    pid = await _product(db_session, tenant, "Tee")
    for code in ["XAB-1", "AB-10", "AB-1"]:
        await _sku(db_session, tenant, pid, code)
    await db_session.commit()
    body = (await client.get(URL, params={"q": "ab-1"}, headers=headers)).json()
    assert [s["sku_code"] for s in body["skus"]] == ["AB-1", "AB-10", "XAB-1"]


async def test_wildcards_are_literal(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    pid = await _product(db_session, tenant, "Sale 50% off")
    await _sku(db_session, tenant, pid, "A_B")
    await _sku(db_session, tenant, pid, "AXB")
    await db_session.commit()
    body = (await client.get(URL, params={"q": "a_b"}, headers=headers)).json()
    assert [s["sku_code"] for s in body["skus"]] == ["A_B"]
    body = (await client.get(URL, params={"q": "50%"}, headers=headers)).json()
    assert [p["name"] for p in body["products"]] == ["Sale 50% off"]


async def test_rejects_short_queries_and_caps_the_limit(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    pid = await _product(db_session, tenant, "Bulk")
    await db_session.execute(
        text(
            "INSERT INTO skus (id,tenant_id,product_id,industry,sku_code) "
            "SELECT gen_random_uuid(),:t,:p,'fashion','BULK-' || n FROM generate_series(1,30) n"
        ),
        {"t": tenant, "p": pid},
    )
    await db_session.commit()
    assert (await client.get(URL, params={"q": " b "}, headers=headers)).status_code == 422
    assert (
        await client.get(URL, params={"q": "bulk", "limit": 21}, headers=headers)
    ).status_code == 422
    body = (await client.get(URL, params={"q": "bulk", "limit": 20}, headers=headers)).json()
    assert len(body["skus"]) == 20


async def test_never_returns_another_tenants_rows(client, db_session, signed_in_workspace):
    mine, headers = await signed_in_workspace()
    theirs, _ = await signed_in_workspace()
    other = await _product(db_session, theirs, "Secret Kurta", external_id="SECRET")
    await _sku(db_session, theirs, other, "SECRET-1")
    await db_session.commit()
    body = (await client.get(URL, params={"q": "secret"}, headers=headers)).json()
    assert body == {"skus": [], "products": []}


async def test_stays_inside_the_active_industry(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace("fashion")
    other_industry = await _product(db_session, tenant, "Kurta Tablets", industry="pharma")
    await _sku(db_session, tenant, other_industry, "KURTA-PH", industry="pharma")
    await db_session.commit()
    body = (await client.get(URL, params={"q": "kurta"}, headers=headers)).json()
    assert body == {"skus": [], "products": []}
