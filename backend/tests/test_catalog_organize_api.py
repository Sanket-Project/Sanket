"""Organize: group what sits in "Imported items" into styles, all or nothing."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field

import pytest
from sqlalchemy import text

from app.core.exceptions import NotFoundError, ValidationError
from app.models.enums import IndustryCode
from app.services import catalog_organize


@dataclass
class G:
    sku_ids: list[uuid.UUID]
    product_id: uuid.UUID | None = None
    name: str | None = None
    category: str | None = None
    brand: str | None = None


@dataclass
class Seeded:
    tenant: uuid.UUID
    catch_all: uuid.UUID
    skus: dict[str, uuid.UUID] = field(default_factory=dict)


async def seed_catch_all(db, tenant) -> Seeded:
    """A workspace that imported before styles existed: every SKU in the catch-all."""
    out = Seeded(tenant=tenant, catch_all=uuid.uuid4())
    async with db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category, external_id) "
            "VALUES (:p, :t, 'fashion', 'Imported items', 'Imported', '__imported__')"),
            {"p": out.catch_all, "t": tenant})
        for code, desc, colour, size in [
            ("AK-TEE-BLK-M", "Kora Tee Black M", "Black", "M"),
            ("AK-TEE-BLK-L", "Kora Tee Black L", "Black", "L"),
            ("AK-KFT-IVR-F", "Free Flow Kaftan Ivory", "Ivory", "FREE"),
            ("LOOSE-1", None, None, None),
        ]:
            sid = uuid.uuid4()
            out.skus[code] = sid
            attrs = '{"brand": "Atelier Kora"' + (f', "color": "{colour}", "size": "{size}"' if colour else "") + "}"
            await s.execute(text(
                "INSERT INTO skus (id, tenant_id, industry, product_id, sku_code, description, attributes) "
                "VALUES (:s, :t, 'fashion', :p, :c, :d, CAST(:a AS jsonb))"),
                {"s": sid, "t": tenant, "p": out.catch_all, "c": code, "d": desc, "a": attrs})
    return out


async def placement(db, tenant):
    async with db.session(str(tenant)) as s:
        rows = await s.execute(text(
            "SELECT s.sku_code, p.name FROM skus s JOIN products p ON p.id = s.product_id ORDER BY 1"))
        return dict(rows.all())


async def test_suggestions_group_catch_all_skus_and_list_leftovers(app_role_db, make_tenant):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    async with app_role_db.session(str(seeded.tenant)) as s:
        assert await catalog_organize.ungrouped_count(s, seeded.tenant) == 4
        got = await catalog_organize.suggestions(s, seeded.tenant)
    assert got["ungrouped_count"] == 4
    assert [(g["name"], g["brand"], [x["sku_code"] for x in g["skus"]]) for g in got["groups"]] == [
        ("Free Flow Kaftan", "Atelier Kora", ["AK-KFT-IVR-F"]),
        ("Kora Tee", "Atelier Kora", ["AK-TEE-BLK-L", "AK-TEE-BLK-M"]),
    ]
    assert [x["sku_code"] for x in got["leftovers"]] == ["LOOSE-1"]


async def test_apply_creates_styles_moves_skus_and_audits(app_role_db, make_tenant):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    groups = [G(name="Kora Tee", category="Tops", sku_ids=[seeded.skus["AK-TEE-BLK-M"], seeded.skus["AK-TEE-BLK-L"]])]
    async with app_role_db.session(str(seeded.tenant)) as s:
        result = await catalog_organize.apply(s, tenant_id=seeded.tenant, industry=IndustryCode.fashion,
                                              user_id=None, groups=groups)
    assert result == {"styles_created": 1, "skus_moved": 2}
    placed = await placement(app_role_db, seeded.tenant)
    assert placed["AK-TEE-BLK-M"] == placed["AK-TEE-BLK-L"] == "Kora Tee"
    async with app_role_db.session(str(seeded.tenant)) as s:
        assert await s.scalar(text("SELECT category FROM products WHERE name = 'Kora Tee'")) == "Tops"
        assert await s.scalar(text(
            "SELECT count(*) FROM audit_log WHERE action = 'catalog.organized'")) == 1


async def test_apply_into_an_existing_style(app_role_db, make_tenant):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    target = uuid.uuid4()
    async with app_role_db.session(str(seeded.tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Kaftans Edit', 'Kaftans')"), {"p": target, "t": seeded.tenant})
        await catalog_organize.apply(s, tenant_id=seeded.tenant, industry=IndustryCode.fashion, user_id=None,
                                     groups=[G(product_id=target, sku_ids=[seeded.skus["LOOSE-1"]])])
    assert (await placement(app_role_db, seeded.tenant))["LOOSE-1"] == "Kaftans Edit"


@pytest.mark.parametrize("case", ["duplicate", "catch_all", "no_name", "too_many"])
async def test_apply_rejects_bad_requests_and_changes_nothing(app_role_db, make_tenant, case):
    seeded = await seed_catch_all(app_role_db, await make_tenant())
    tee = seeded.skus["AK-TEE-BLK-M"]
    groups = {
        "duplicate": [G(name="A", sku_ids=[tee]), G(name="B", sku_ids=[tee])],
        "catch_all": [G(product_id=seeded.catch_all, sku_ids=[tee])],
        "no_name": [G(name="   ", sku_ids=[tee])],
        "too_many": [G(name="A", sku_ids=[uuid.uuid4() for _ in range(5001)])],
    }[case]
    before = await placement(app_role_db, seeded.tenant)
    with pytest.raises(ValidationError):
        async with app_role_db.session(str(seeded.tenant)) as s:
            await catalog_organize.apply(s, tenant_id=seeded.tenant, industry=IndustryCode.fashion,
                                         user_id=None, groups=groups)
    assert await placement(app_role_db, seeded.tenant) == before


async def test_another_workspaces_ids_are_not_found_and_nothing_changes(app_role_db, make_tenant):
    mine = await seed_catch_all(app_role_db, await make_tenant())
    theirs = await seed_catch_all(app_role_db, await make_tenant())
    before_mine, before_theirs = await placement(app_role_db, mine.tenant), await placement(app_role_db, theirs.tenant)
    for groups in (
        [G(name="Kora Tee", sku_ids=[mine.skus["AK-TEE-BLK-M"], theirs.skus["AK-TEE-BLK-L"]])],
        [G(product_id=theirs.catch_all, sku_ids=[mine.skus["AK-TEE-BLK-M"]])],
    ):
        with pytest.raises(NotFoundError):
            async with app_role_db.session(str(mine.tenant)) as s:
                await catalog_organize.apply(s, tenant_id=mine.tenant, industry=IndustryCode.fashion,
                                             user_id=None, groups=groups)
    assert await placement(app_role_db, mine.tenant) == before_mine
    assert await placement(app_role_db, theirs.tenant) == before_theirs


async def test_organize_api_round_trip_and_empty_catch_all_is_hidden(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    seeded = await seed_catch_all(app_role_db, tenant)
    summary = await client.get("/api/v1/products/organize/summary", headers=headers)
    assert summary.status_code == 200, summary.text
    assert summary.json() == {"ungrouped_count": 4}
    sugg = (await client.get("/api/v1/products/organize/suggestions", headers=headers)).json()
    body = {"groups": [
        {"name": g["name"], "category": "Tops", "brand": g["brand"], "sku_ids": [x["id"] for x in g["skus"]]}
        for g in sugg["groups"]] + [{"name": "Loose Edit", "category": "Misc", "sku_ids": [str(seeded.skus["LOOSE-1"])]}]}
    r = await client.post("/api/v1/products/organize", headers=headers, json=body)
    assert r.status_code == 200, r.text
    assert r.json() == {"styles_created": 3, "skus_moved": 4}
    names = [p["name"] for p in (await client.get("/api/v1/products", headers=headers)).json()]
    assert "Imported items" not in names
    assert sorted(names) == ["Free Flow Kaftan", "Kora Tee", "Loose Edit"]


async def test_organize_api_answers_404_and_422(client, signed_in_workspace, app_role_db, make_tenant):
    tenant, headers = await signed_in_workspace("fashion")
    mine = await seed_catch_all(app_role_db, tenant)
    theirs = await seed_catch_all(app_role_db, await make_tenant())
    foreign = await client.post("/api/v1/products/organize", headers=headers, json={"groups": [
        {"name": "X", "sku_ids": [str(theirs.skus["AK-TEE-BLK-M"])]}]})
    assert foreign.status_code == 404
    dup = await client.post("/api/v1/products/organize", headers=headers, json={"groups": [
        {"name": "A", "sku_ids": [str(mine.skus["LOOSE-1"])]}, {"name": "B", "sku_ids": [str(mine.skus["LOOSE-1"])]}]})
    assert dup.status_code == 422
    empty = await client.post("/api/v1/products/organize", headers=headers, json={"groups": []})
    assert empty.status_code == 422
