"""Remediation for SKUs that earlier imports left on the "Imported items" catch-all.

Dry run by default; --apply backs every SKU's previous product up to a JSON file first, moves
only active SKUs whose stored label names a product, records where each came from, writes an
audit entry, and deletes nothing.
"""

from __future__ import annotations

import json
import uuid

from sqlalchemy import text

from app.models.enums import IndustryCode
from app.scripts.regroup_imported_skus import regroup
from app.services.integrations import file_import as fi


async def _seed(db, tenant) -> dict[str, uuid.UUID]:
    async with db.session(str(tenant)) as s:
        catch_all = await fi._ensure_import_product(s, tenant, IndustryCode.fashion)
        top = (await s.execute(text(
            "INSERT INTO products (tenant_id, industry, name, category, status, attributes) "
            "VALUES (:t, 'fashion', 'Mira Linen Top', 'Tops', 'active', '{}'::jsonb) RETURNING id"), {"t": str(tenant)})).scalar_one()
        for code, description, size, color, active in (
            ("A-L", "Ishani Denim Cropped Bottoms - Emerald / L", "L", "Emerald", True),
            ("A-M", "Ishani Denim Cropped Bottoms - Emerald / M", "M", "Emerald", True),
            ("B-S", "Mira Linen Top - White / S", "S", "White", True),
            ("OLD-1", "Old Thing - Red / S", "S", "Red", False),
            ("NODESC", None, None, None, True),
        ):
            await s.execute(text(
                "INSERT INTO skus (tenant_id, product_id, industry, sku_code, description, attributes, is_active) "
                "VALUES (:t, :p, 'fashion', :c, :d, CAST(:a AS jsonb), :active)"
            ), {"t": str(tenant), "p": catch_all, "c": code, "d": description, "active": active,
                "a": json.dumps({"source": "upload", "brand": "Swecha", **({"size": size, "color": color} if size else {})})})
    return {"catch_all": catch_all, "top": top}


async def _placement(db, tenant) -> dict[str, tuple[str, str | None]]:
    async with db.session(str(tenant)) as s:
        rows = (await s.execute(text(
            "SELECT k.sku_code, p.name, k.attributes->>'regrouped_from' FROM skus k JOIN products p ON p.id = k.product_id"
        ))).all()
    return {code: (name, origin) for code, name, origin in rows}


async def test_a_dry_run_reports_the_plan_and_changes_nothing(app_role_db, make_tenant, tmp_path):
    tenant = await make_tenant()
    await _seed(app_role_db, tenant)
    before = await _placement(app_role_db, tenant)

    async with app_role_db.session(str(tenant)) as s:
        report = await regroup(s, tenant, apply=False, backup_dir=tmp_path)

    assert report == {
        "dry_run": True, "skus_on_catch_all": 5, "skus_to_move": 3, "products_to_create": 1,
        "existing_products_used": 1, "inactive_left": 1, "unidentified_left": 1, "backup": None,
    }
    assert await _placement(app_role_db, tenant) == before
    assert list(tmp_path.iterdir()) == []


async def test_apply_moves_named_active_skus_with_a_backup_and_an_audit_entry(app_role_db, make_tenant, tmp_path):
    tenant = await make_tenant()
    ids = await _seed(app_role_db, tenant)
    async with app_role_db.session(str(tenant)) as s:
        sku_ids_before = set((await s.execute(text("SELECT id FROM skus"))).scalars())

    async with app_role_db.session(str(tenant)) as s:
        report = await regroup(s, tenant, apply=True, backup_dir=tmp_path)

    assert report["dry_run"] is False
    assert (report["skus_moved"], report["products_created"]) == (3, 1)
    catch_all = str(ids["catch_all"])
    assert await _placement(app_role_db, tenant) == {
        "A-L": ("Ishani Denim Cropped Bottoms", catch_all),
        "A-M": ("Ishani Denim Cropped Bottoms", catch_all),
        "B-S": ("Mira Linen Top", catch_all),
        "OLD-1": ("Imported items", None),
        "NODESC": ("Imported items", None),
    }
    async with app_role_db.session(str(tenant)) as s:
        assert set((await s.execute(text("SELECT id FROM skus"))).scalars()) == sku_ids_before  # nothing deleted
        assert (await s.execute(text("SELECT brand FROM products WHERE name = 'Ishani Denim Cropped Bottoms'"))).scalar_one() == "Swecha"
        audit = (await s.execute(text(
            "SELECT new_value FROM audit_log WHERE action = 'catalogue.skus_regrouped'"))).scalar_one()
    assert audit["skus_moved"] == 3
    backup = json.loads((tmp_path / report["backup"]).read_text(encoding="utf-8"))
    assert backup["tenant_id"] == str(tenant)
    assert {row["sku_code"]: row["product_id"] for row in backup["skus"]} == {"A-L": catch_all, "A-M": catch_all, "B-S": catch_all}

    async with app_role_db.session(str(tenant)) as s:
        again = await regroup(s, tenant, apply=True, backup_dir=tmp_path)
    assert (again["skus_moved"], again["products_created"]) == (0, 0)


async def test_a_workspace_without_a_catch_all_has_nothing_to_do(app_role_db, make_tenant, tmp_path):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as s:
        report = await regroup(s, tenant, apply=True, backup_dir=tmp_path)
    assert report["skus_on_catch_all"] == 0
    assert report["skus_moved"] == 0
