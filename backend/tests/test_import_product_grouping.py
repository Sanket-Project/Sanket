"""File imports create real products and link each SKU to its product.

Manual-testing report, 1 Dec 2026, issue 6: every file import (Integrations upload, Smart
import, onboarding) wrote all SKUs under one catch-all product, "Imported items", and threw the
product name and category away. These tests pin the fix in ``file_import.import_rows``.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

from app.models.enums import IndustryCode
from app.services.integrations import file_import as fi

# The user's example: three shirts, three sizes each — 3 products, 9 SKUs. Two of the shirts
# carry colour and size in the name, as many exports do.
SHIRTS = (
    "sku,name,category,brand,size,color,price\n"
    "PCS-BLK-S,Printed Cotton Shirt,Shirts,Kora,S,Black,999\n"
    "PCS-BLK-M,Printed Cotton Shirt,Shirts,Kora,M,Black,999\n"
    "PCS-BLK-L,Printed Cotton Shirt,Shirts,Kora,L,Black,999\n"
    "LKS-IVR-S,Linen Kurta Shirt - Ivory - S,Shirts,Kora,S,Ivory,1299\n"
    "LKS-IVR-M,Linen Kurta Shirt - Ivory - M,Shirts,Kora,M,Ivory,1299\n"
    "LKS-IVR-L,Linen Kurta Shirt - Ivory - L,Shirts,Kora,L,Ivory,1299\n"
    "OXS-BLU-S,Oxford Shirt — Blue — S,Shirts,,S,Blue,1499\n"
    "OXS-BLU-M,Oxford Shirt — Blue — M,Shirts,,M,Blue,1499\n"
    "OXS-BLU-L,Oxford Shirt — Blue — L,Shirts,,L,Blue,1499\n"
)


async def _import(db, tenant, content: str, kind: str = "products", **kwargs):
    headers, records = fi.parse_table("catalog.csv", content.encode())
    return await fi.import_rows(db=db, tenant_id=tenant, industry=IndustryCode.fashion, kind=kind,
                                headers=headers, records=records, **kwargs)


async def _catalogue(db, tenant) -> dict[str, dict]:
    """Product name -> its id, code, category, brand and sorted SKU codes (catch-all included)."""
    async with db.session(str(tenant)) as s:
        rows = (await s.execute(text(
            "SELECT p.id, p.name, p.external_id, p.category, p.brand, "
            "       COALESCE(array_agg(k.sku_code ORDER BY k.sku_code) FILTER (WHERE k.id IS NOT NULL), '{}') "
            "FROM products p LEFT JOIN skus k ON k.product_id = p.id GROUP BY p.id"
        ))).all()
    return {name: {"id": pid, "code": code, "category": cat, "brand": brand, "skus": list(skus)}
            for pid, name, code, cat, brand, skus in rows}


async def _add_product(db, tenant, name, *, external_id=None, category="Uncategorized", brand=None) -> uuid.UUID:
    async with db.session(str(tenant)) as s:
        return (await s.execute(text(
            "INSERT INTO products (tenant_id, industry, external_id, name, category, brand, status, attributes) "
            "VALUES (:t, 'fashion', :e, :n, :c, :b, 'active', '{}'::jsonb) RETURNING id"
        ), {"t": str(tenant), "e": external_id, "n": name, "c": category, "b": brand})).scalar_one()


async def test_the_example_file_creates_three_products_with_three_skus_each(app_role_db, make_tenant):
    tenant = await make_tenant()
    stats = await _import(app_role_db, tenant, SHIRTS)

    assert stats["products_created"] == 3
    assert stats["skus_created"] == 9
    catalogue = await _catalogue(app_role_db, tenant)
    assert catalogue["Printed Cotton Shirt"]["skus"] == ["PCS-BLK-L", "PCS-BLK-M", "PCS-BLK-S"]
    assert catalogue["Linen Kurta Shirt"]["skus"] == ["LKS-IVR-L", "LKS-IVR-M", "LKS-IVR-S"]
    assert catalogue["Oxford Shirt"]["skus"] == ["OXS-BLU-L", "OXS-BLU-M", "OXS-BLU-S"]
    assert catalogue["Printed Cotton Shirt"]["category"] == "Shirts"
    assert catalogue["Printed Cotton Shirt"]["brand"] == "Kora"
    assert catalogue.get("Imported items", {"skus": []})["skus"] == []
    async with app_role_db.session(str(tenant)) as s:
        sku = (await s.execute(text(
            "SELECT description, unit_price, attributes->>'size', attributes->>'color' FROM skus WHERE sku_code = 'LKS-IVR-M'"
        ))).one()
    # The SKU keeps the row's full label and its own variant attributes and price.
    assert sku == ("Linen Kurta Shirt - Ivory - M", 1299, "M", "Ivory")


async def test_a_repeated_import_creates_nothing_new(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, SHIRTS)
    before = await _catalogue(app_role_db, tenant)

    again = await _import(app_role_db, tenant, SHIRTS)

    assert again["products_created"] == 0
    assert again["skus_created"] == 0
    assert again["rows_imported"] == 9
    assert await _catalogue(app_role_db, tenant) == before


async def test_skus_link_to_existing_products_by_their_product_code(app_role_db, make_tenant):
    # The shape of the user's skus.csv: a product_external_id column naming the parent product.
    tenant = await make_tenant()
    bottoms = await _add_product(app_role_db, tenant, "Ishani Denim Cropped Bottoms", external_id="SWF-BTM-001", category="Bottoms")
    tops = await _add_product(app_role_db, tenant, "Mira Linen Top", external_id="SWF-TOP-002", category="Tops")
    stats = await _import(app_role_db, tenant, (
        "product_external_id,sku_code,description,size,color\n"
        "SWF-BTM-001,SWF-BTM-001-EMR-L,Ishani Denim Cropped Bottoms - Emerald / L,L,Emerald\n"
        "SWF-BTM-001,SWF-BTM-001-EMR-M,Ishani Denim Cropped Bottoms - Emerald / M,M,Emerald\n"
        "SWF-TOP-002,SWF-TOP-002-WHT-S,Mira Linen Top - White / S,S,White\n"
    ))

    assert stats["products_created"] == 0
    catalogue = await _catalogue(app_role_db, tenant)
    assert catalogue["Ishani Denim Cropped Bottoms"]["id"] == bottoms
    assert catalogue["Ishani Denim Cropped Bottoms"]["skus"] == ["SWF-BTM-001-EMR-L", "SWF-BTM-001-EMR-M"]
    assert catalogue["Mira Linen Top"]["id"] == tops
    assert catalogue["Mira Linen Top"]["skus"] == ["SWF-TOP-002-WHT-S"]


async def test_a_style_code_names_the_product_and_is_adopted_by_a_same_name_product(app_role_db, make_tenant):
    tenant = await make_tenant()
    existing = await _add_product(app_role_db, tenant, "Linen Kurta Shirt")
    stats = await _import(app_role_db, tenant, (
        "style_no,sku,name,size\n"
        "LKS,LKS-S,Linen Kurta Shirt,S\n"
        "LKS,LKS-M,Linen Kurta Shirt,M\n"
        "NEW,NEW-S,Nehru Jacket,S\n"
    ))

    assert stats["products_created"] == 1
    catalogue = await _catalogue(app_role_db, tenant)
    assert catalogue["Linen Kurta Shirt"] == {**catalogue["Linen Kurta Shirt"], "id": existing, "code": "LKS", "skus": ["LKS-M", "LKS-S"]}
    assert catalogue["Nehru Jacket"]["code"] == "NEW"


async def test_a_file_never_overwrites_values_a_product_already_has(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _add_product(app_role_db, tenant, "Printed Cotton Shirt", category="Tops", brand="House")
    await _add_product(app_role_db, tenant, "Oxford Shirt")  # Uncategorized, no brand

    await _import(app_role_db, tenant, SHIRTS.replace(",Shirts,,", ",Shirts,Kora,"))

    catalogue = await _catalogue(app_role_db, tenant)
    assert (catalogue["Printed Cotton Shirt"]["category"], catalogue["Printed Cotton Shirt"]["brand"]) == ("Tops", "House")
    assert (catalogue["Oxford Shirt"]["category"], catalogue["Oxford Shirt"]["brand"]) == ("Shirts", "Kora")


async def test_a_reimport_moves_a_sku_off_the_catch_all_without_touching_its_sales(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, "sku,price\nPCS-BLK-S,999\n")
    await _import(app_role_db, tenant, "sku,quantity,timestamp\nPCS-BLK-S,3,2026-03-02\n", kind="sales")
    catalogue = await _catalogue(app_role_db, tenant)
    assert catalogue["Imported items"]["skus"] == ["PCS-BLK-S"]
    async with app_role_db.session(str(tenant)) as s:
        sku_id = (await s.execute(text("SELECT id FROM skus WHERE sku_code = 'PCS-BLK-S'"))).scalar_one()

    await _import(app_role_db, tenant, SHIRTS)

    catalogue = await _catalogue(app_role_db, tenant)
    assert "PCS-BLK-S" in catalogue["Printed Cotton Shirt"]["skus"]
    assert catalogue["Imported items"]["skus"] == []
    async with app_role_db.session(str(tenant)) as s:
        assert (await s.execute(text("SELECT id FROM skus WHERE sku_code = 'PCS-BLK-S'"))).scalar_one() == sku_id
        assert (await s.execute(text("SELECT count(*) FROM historical_sales WHERE sku_id = :s"), {"s": sku_id})).scalar_one() == 1


async def test_rows_that_say_nothing_about_their_product_stay_where_they_are(app_role_db, make_tenant):
    tenant = await make_tenant()
    await _import(app_role_db, tenant, SHIRTS)
    stats = await _import(app_role_db, tenant, "sku,price\nPCS-BLK-S,1099\nLOOSE-1,10\n")

    assert stats["products_created"] == 0
    catalogue = await _catalogue(app_role_db, tenant)
    assert "PCS-BLK-S" in catalogue["Printed Cotton Shirt"]["skus"]  # not dragged back to the catch-all
    assert catalogue["Imported items"]["skus"] == ["LOOSE-1"]


async def test_another_workspaces_products_are_never_matched(app_role_db, make_tenant):
    other = await make_tenant()
    await _add_product(app_role_db, other, "Printed Cotton Shirt", external_id="PCS")
    tenant = await make_tenant()

    stats = await _import(app_role_db, tenant, "style,sku,name,size\nPCS,PCS-S,Printed Cotton Shirt,S\n")

    assert stats["products_created"] == 1
    mine = await _catalogue(app_role_db, tenant)
    theirs = await _catalogue(app_role_db, other)
    assert mine["Printed Cotton Shirt"]["skus"] == ["PCS-S"]
    assert theirs["Printed Cotton Shirt"]["skus"] == []


@pytest.mark.parametrize(("label", "size", "color", "expected"), [
    ("Printed Cotton Shirt — Black — Small", "Small", "Black", "Printed Cotton Shirt"),
    ("Ishani Denim Cropped Bottoms - Emerald / L", "L", "Emerald", "Ishani Denim Cropped Bottoms"),
    ("Linen Kurta Shirt - Ivory - M", None, None, "Linen Kurta Shirt - Ivory"),  # M is a size token; colour unknown
    ("Oxford Shirt | Navy | XL", "XL", None, "Oxford Shirt | Navy"),  # Navy unknown without a colour value
    ("T-Shirt", "M", "Red", "T-Shirt"),
    ("Kurta - Cotton", None, None, "Kurta - Cotton"),
    ("XL", "XL", None, "XL"),  # never strips the whole label
])
def test_product_name_from_label_drops_trailing_colour_and_size(label, size, color, expected):
    assert fi.product_name_from_label(label, size=size, color=color) == expected


async def test_a_style_number_is_qualified_by_its_brand(app_role_db, make_tenant):
    # Multi-brand stock reports reuse vendor style numbers: MYVI 0007 and SUKANYA 0007 are
    # different products. An explicit product code is still used exactly as given.
    tenant = await make_tenant()
    stats = await _import(app_role_db, tenant, (
        "style_no,brand,sku,name,size\n"
        "0007,MYVI,MYVI-0007-L,Kurti,L\n"
        "0007,SUKANYA,SUKANYA-0007-L,Straight Pant,L\n"
    ))
    assert stats["products_created"] == 2
    catalogue = await _catalogue(app_role_db, tenant)
    assert (catalogue["Kurti"]["code"], catalogue["Straight Pant"]["code"]) == ("MYVI-0007", "SUKANYA-0007")


def test_every_product_import_path_offers_the_product_and_style_columns():
    from app.services.integrations.import_layout import fields_for
    from app.services.integrations.import_plan import DESTINATION_FIELDS
    for fields in (fields_for("products"), DESTINATION_FIELDS["products"]):
        assert {"product", "style"} <= set(fields)
    assert fi._build_header_map(["Product External ID", "Style No", "SKU Code"]) == {
        "product": "Product External ID", "style": "Style No", "sku": "SKU Code"}
