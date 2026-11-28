"""A style's product is found by key, then by name, and only then created."""
from __future__ import annotations

import uuid

from sqlalchemy import text

from app.models.enums import IndustryCode
from app.services.catalog_styles import StyleIdentity, ensure_style_product

BLAZER = StyleIdentity(key="kora linen blazer", name="Kora Linen Blazer", style_code=None)


async def _products(db, tenant):
    async with db.session(str(tenant)) as s:
        rows = await s.execute(text(
            "SELECT name, external_id, category, brand, attributes FROM products ORDER BY name"))
        return [tuple(r) for r in rows.all()]


async def test_creates_once_then_finds_by_key(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        first, created = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER,
            category="Blazers", brand="Atelier Kora")
    async with app_role_db.session(str(tenant)) as s:
        again, created_again = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER, category="Other")
    assert created is True and created_again is False and first == again
    [(name, external_id, category, brand, attributes)] = await _products(app_role_db, tenant)
    assert (name, external_id, category, brand) == (
        "Kora Linen Blazer", "style:kora linen blazer", "Blazers", "Atelier Kora")
    assert attributes == {"source": "upload", "style_code": None}


async def test_missing_category_is_uncategorized(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        await ensure_style_product(s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER)
    assert (await _products(app_role_db, tenant))[0][2] == "Uncategorized"


async def test_reuses_a_same_named_product_and_gives_it_the_style_key(app_role_db, make_tenant):
    tenant = await make_tenant()
    pid = uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category) "
            "VALUES (:p, :t, 'fashion', 'KORA linen BLAZER', 'Blazers')"), {"p": pid, "t": tenant})
    async with app_role_db.session(str(tenant)) as s:
        found, created = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER)
    assert (found, created) == (pid, False)
    assert (await _products(app_role_db, tenant))[0][1] == "style:kora linen blazer"


async def test_leaves_a_different_external_id_alone(app_role_db, make_tenant):
    tenant = await make_tenant()
    pid = uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category, external_id) "
            "VALUES (:p, :t, 'fashion', 'Kora Linen Blazer', 'Blazers', 'ERP-77')"), {"p": pid, "t": tenant})
    async with app_role_db.session(str(tenant)) as s:
        found, _ = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=BLAZER)
    assert found == pid
    assert (await _products(app_role_db, tenant))[0][1] == "ERP-77"


async def test_never_matches_the_catch_all_product(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text(
            "INSERT INTO products (id, tenant_id, industry, name, category, external_id) "
            "VALUES (:p, :t, 'fashion', 'Imported items', 'Imported', '__imported__')"),
            {"p": uuid.uuid4(), "t": tenant})
    ident = StyleIdentity(key="imported items", name="Imported items", style_code=None)
    async with app_role_db.session(str(tenant)) as s:
        _, created = await ensure_style_product(
            s, tenant_id=tenant, industry=IndustryCode.fashion, identity=ident)
    assert created is True


async def test_another_workspace_product_is_invisible(app_role_db, make_tenant):
    mine, theirs = await make_tenant(), await make_tenant()
    async with app_role_db.session(str(theirs)) as s:
        await ensure_style_product(s, tenant_id=theirs, industry=IndustryCode.fashion, identity=BLAZER)
    async with app_role_db.session(str(mine)) as s:
        _, created = await ensure_style_product(
            s, tenant_id=mine, industry=IndustryCode.fashion, identity=BLAZER)
    assert created is True
    assert len(await _products(app_role_db, mine)) == 1
