"""A catalogue import builds real styles; it never shuffles SKUs someone placed."""
from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import text

from app.models.enums import IndustryCode
from app.services.integrations import file_import as fi

HEADERS = ["SKU", "Style Code", "Product Name", "Colour", "Size", "Category", "Selling Price",
           "Unit Cost", "Lead Time (days)", "MOQ"]


def _row(sku, style, name, colour, size, category="Blazers", price="4990", cost="1850", lead="21", moq="6"):
    return dict(zip(HEADERS, [sku, style, name, colour, size, category, price, cost, lead, moq]))


CATALOG = [
    _row("AK-BLZ-OLV-M", "AK-BLZ", "Kora Draped Linen Blazer - Olive - M", "Olive", "M"),
    _row("AK-BLZ-OLV-L", "AK-BLZ", "Kora Draped Linen Blazer - Olive - L", "Olive", "L"),
    _row("AK-BLZ-IVR-M", "AK-BLZ", "Kora Draped Linen Blazer - Ivory - M", "Ivory", "M"),
    _row("AK-KFT-IVR-F", "AK-KFT", "Free Flow Kaftan Ivory FREE", "Ivory", "FREE", "Kaftans", "3290", "990", "14", "10"),
    _row("AK-KFT-RST-F", "AK-KFT", "Free Flow Kaftan Rust FREE", "Rust", "FREE", "Kaftans", "3290", "990", "14", "10"),
]


async def _import(db, tenant, rows, headers=HEADERS):
    return await fi.import_rows(db=db, tenant_id=tenant, industry=IndustryCode.fashion,
                                kind="products", headers=headers, records=rows, currency="INR")


async def _placement(db, tenant):
    async with db.session(str(tenant)) as s:
        rows = await s.execute(text(
            "SELECT s.sku_code, p.name FROM skus s JOIN products p ON p.id = s.product_id ORDER BY s.sku_code"))
        return dict(rows.all())


async def test_style_column_groups_variants_into_named_styles(app_role_db, make_tenant):
    tenant = await make_tenant()
    stats = await _import(app_role_db, tenant, CATALOG)
    assert stats["products_created"] == 2
    assert (stats["skus_in_styles"], stats["skus_ungrouped"]) == (5, 0)
    assert await _placement(app_role_db, tenant) == {
        "AK-BLZ-IVR-M": "Kora Draped Linen Blazer", "AK-BLZ-OLV-L": "Kora Draped Linen Blazer",
        "AK-BLZ-OLV-M": "Kora Draped Linen Blazer", "AK-KFT-IVR-F": "Free Flow Kaftan",
        "AK-KFT-RST-F": "Free Flow Kaftan"}
    async with app_role_db.session(str(tenant)) as s:
        cats = dict((await s.execute(text(
            "SELECT name, category FROM products WHERE external_id LIKE 'style:%'"))).all())
        sku = (await s.execute(text(
            "SELECT unit_cost, unit_price, lead_time_days, moq, attributes->>'style' "
            "FROM skus WHERE sku_code = 'AK-BLZ-OLV-M'"))).one()
    assert cats == {"Kora Draped Linen Blazer": "Blazers", "Free Flow Kaftan": "Kaftans"}
    assert tuple(sku) == (Decimal("1850.0000"), Decimal("4990.0000"), 21, 6, "AK-BLZ")


async def test_names_alone_give_the_same_styles(app_role_db, make_tenant):
    tenant = await make_tenant()
    headers = [h for h in HEADERS if h != "Style Code"]
    rows = [{k: v for k, v in r.items() if k != "Style Code"} for r in CATALOG]
    stats = await _import(app_role_db, tenant, rows, headers)
    assert stats["products_created"] == 2
    assert set((await _placement(app_role_db, tenant)).values()) == {
        "Kora Draped Linen Blazer", "Free Flow Kaftan"}


async def test_sku_only_rows_stay_ungrouped(app_role_db, make_tenant):
    tenant = await make_tenant()
    stats = await _import(app_role_db, tenant, [{"SKU": "LOOSE-1"}], ["SKU"])
    assert (stats["skus_in_styles"], stats["skus_ungrouped"], stats["products_created"]) == (0, 1, 0)
    assert await _placement(app_role_db, tenant) == {"LOOSE-1": "Imported items"}


async def test_reimporting_the_same_file_creates_nothing_new(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, CATALOG)
    again = await _import(app_role_db, tenant, CATALOG)
    assert (again["products_created"], again["skus_created"]) == (0, 0)
    async with app_role_db.session(str(tenant)) as s:
        assert await s.scalar(text("SELECT count(*) FROM products WHERE external_id LIKE 'style:%'")) == 2


async def test_catch_all_skus_move_into_their_style_on_reimport(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, [{"SKU": r["SKU"]} for r in CATALOG], ["SKU"])
    assert set((await _placement(app_role_db, tenant)).values()) == {"Imported items"}
    stats = await _import(app_role_db, tenant, CATALOG)
    assert stats["skus_in_styles"] == 5
    assert set((await _placement(app_role_db, tenant)).values()) == {
        "Kora Draped Linen Blazer", "Free Flow Kaftan"}


async def test_a_sku_someone_placed_is_never_moved_by_an_upload(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, CATALOG)
    chosen = uuid.uuid4()
    async with app_role_db.session(str(tenant)) as s:
        await s.execute(text("INSERT INTO products (id, tenant_id, industry, name, category) "
                             "VALUES (:p, :t, 'fashion', 'Festive Capsule', 'Edits')"), {"p": chosen, "t": tenant})
        await s.execute(text("UPDATE skus SET product_id = :p WHERE sku_code = 'AK-BLZ-OLV-M'"), {"p": chosen})
    await _import(app_role_db, tenant, CATALOG)
    assert (await _placement(app_role_db, tenant))["AK-BLZ-OLV-M"] == "Festive Capsule"


async def test_category_disagreement_uses_the_most_common_and_warns_once(app_role_db, make_tenant):
    tenant = await make_tenant()
    rows = [dict(r) for r in CATALOG[:3]]
    rows[2]["Category"] = "Jackets"
    stats = await _import(app_role_db, tenant, rows)
    assert [w for w in stats["warnings"] if "categories" in w] == [
        "Style Kora Draped Linen Blazer: rows list 2 categories; used Blazers"]


async def test_blank_buying_cells_keep_stored_values(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, CATALOG[:1])
    blank = dict(CATALOG[0], **{"Unit Cost": "", "Lead Time (days)": "", "MOQ": ""})
    await _import(app_role_db, tenant, [blank])
    async with app_role_db.session(str(tenant)) as s:
        sku = (await s.execute(text(
            "SELECT unit_cost, lead_time_days, moq FROM skus WHERE sku_code = 'AK-BLZ-OLV-M'"))).one()
    assert tuple(sku) == (Decimal("1850.0000"), 21, 6)


async def test_a_bad_lead_time_skips_only_that_row(app_role_db, make_tenant):
    tenant = await make_tenant()
    rows = [dict(CATALOG[0], **{"Lead Time (days)": "12.5"}), CATALOG[1]]
    stats = await _import(app_role_db, tenant, rows)
    assert stats["rows_imported"] == 1
    assert any("AK-BLZ-OLV-M" in e and "lead time" in e for e in stats["errors"])


async def test_top_products_show_the_style_name(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace("fashion")
    await _import(app_role_db, tenant, CATALOG[:1])
    await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion, kind="sales",
                         headers=["SKU", "Qty", "Date"],
                         records=[{"SKU": "AK-BLZ-OLV-M", "Qty": "3", "Date": "2026-11-02"}])
    r = await client.get("/api/v1/analytics/sales/top-products?period=all", headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["products"][0]["product_name"] == "Kora Draped Linen Blazer"
