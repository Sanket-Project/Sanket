"""Regression contracts for production-readiness ingestion findings 6/7/19/21."""

from datetime import UTC, datetime
from decimal import Decimal
from unittest.mock import MagicMock

import pytest

from app.services.integrations import file_import as fi


@pytest.mark.parametrize(("raw", "expected"), [
    ("1.2E+03", Decimal("1200")), ("(5)", Decimal("-5")),
    ("-1.2e-2", Decimal("-0.012")), ("USD 1,200.50", Decimal("1200.50")),
])
def test_numeric_representation_preserves_value_and_sign(raw, expected):
    assert fi._to_decimal(raw) == expected


@pytest.mark.parametrize("raw", ["2.5", "1.234", float("nan"), float("inf"), "2147483648"])
def test_integer_quantity_never_truncates_or_overflows(raw):
    assert fi._to_int(raw) is None


@pytest.mark.parametrize("raw", ["12 widgets", "1-2", "5%", "NaN", "Infinity"])
def test_numeric_parser_does_not_strip_meaningful_content(raw):
    assert fi._to_decimal(raw) is None


def test_parenthesized_sales_quantity_is_rejected_as_negative():
    with pytest.raises(fi.RowError, match="negative quantity"):
        fi.map_sales_row({"sku": "A", "qty": "(5)", "date": "2026-01-02"},
                         {"sku": "sku", "quantity": "qty", "timestamp": "date"})


def test_invalid_optional_returns_are_not_silently_discarded():
    with pytest.raises(fi.RowError, match="returns"):
        fi.map_sales_row({"sku": "A", "qty": "5", "date": "2026-01-02", "returns": "2.5"},
                         {"sku": "sku", "quantity": "qty", "timestamp": "date", "returns": "returns"})


@pytest.mark.asyncio
async def test_partial_sales_file_is_rejected_before_database_write():
    db = MagicMock()
    db.session.side_effect = AssertionError("invalid sales rows reached a write transaction")
    with pytest.raises(ValueError, match="invalid sales row"):
        await fi.import_rows(db=db, tenant_id="tenant", industry="fashion", kind="sales",
                             headers=["sku", "qty", "date"], records=[
                                 {"sku": "A", "qty": "3", "date": "2026-01-02"},
                                 {"sku": "A", "qty": "oops", "date": "2026-01-03"},
                             ])
    db.session.assert_not_called()


@pytest.mark.asyncio
async def test_ambiguous_direct_sales_import_requires_review_before_write():
    db = MagicMock()
    db.session.side_effect = AssertionError("ambiguous dates reached a write transaction")
    with pytest.raises(ValueError, match="date order"):
        await fi.import_rows(db=db, tenant_id="tenant", industry="fashion", kind="sales",
                             headers=["sku", "qty", "date"], records=[
                                 {"sku": "A", "qty": "3", "date": "01/02/2026"},
                                 {"sku": "A", "qty": "3", "date": "01/13/2026"},
                             ])
    db.session.assert_not_called()


def test_numeric_date_with_time_requires_explicit_order():
    from app.services.integrations.import_dates import resolve_dates
    rows = [{"date": "01/02/2026 14:30"}]
    with pytest.raises(ValueError, match="date order"):
        resolve_dates(rows, "date", None)
    resolved = resolve_dates(rows, "date", "mdy")
    assert fi._to_datetime(resolved[0]["date"]) == datetime(2026, 1, 2, 14, 30, tzinfo=UTC)


@pytest.mark.parametrize("field", ["price", "revenue", "discount"])
def test_invalid_supplied_money_is_a_row_error(field):
    with pytest.raises(fi.RowError, match=field):
        fi.map_sales_row({"sku": "A", "qty": "5", "date": "2026-01-02", field: "5%"},
                         {"sku": "sku", "quantity": "qty", "timestamp": "date", field: field})


@pytest.mark.parametrize("raw", ["1,2,3", "1.23.456,78", "12,34.56"])
def test_malformed_grouping_is_not_guessed(raw):
    assert fi._to_decimal(raw) is None


@pytest.mark.parametrize("raw", ["1,234", "1.234", "-12,345", "EUR 12.345", "1,234e3"])
def test_ambiguous_separators_require_explicit_source_correction(raw):
    assert fi._to_decimal(raw) is None


@pytest.mark.parametrize("raw", [Decimal("1.234"), 1.234])
def test_typed_numeric_cells_do_not_inherit_text_locale_ambiguity(raw):
    assert fi._to_decimal(raw) == Decimal("1.234")


@pytest.mark.parametrize("field", ["reserved", "inbound"])
def test_invalid_optional_inventory_quantities_are_not_fabricated_zero(field):
    with pytest.raises(fi.RowError, match=field):
        fi.map_inventory_row({"sku": "A", "available": "3", field: "bad"},
                             {"sku": "sku", "available": "available", field: field})


def test_invalid_supplied_product_price_is_not_silently_erased():
    with pytest.raises(fi.RowError, match="price"):
        fi.map_product_row({"sku": "A", "price": "1,234"}, {"sku": "sku", "price": "price"})


def test_legacy_csv_rejects_too_many_columns():
    with pytest.raises(ValueError, match="columns"):
        fi.parse_table("wide.csv", (",".join("c" + str(i) for i in range(201)) + "\n").encode())


def test_legacy_csv_rejects_non_utf8_instead_of_replacing():
    with pytest.raises(ValueError, match="UTF-8"):
        fi.parse_table("invalid.csv", b"sku,qty,date\n\xff,2,2026-01-02\n")


def test_legacy_xlsx_rejects_archive_bomb_before_openpyxl(monkeypatch):
    import io
    import zipfile

    import openpyxl
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", b"x" * 200_000)
    monkeypatch.setattr(openpyxl, "load_workbook", lambda *a, **kw: pytest.fail("must reject before openpyxl"))
    with pytest.raises(ValueError, match="expansion"):
        fi.parse_table("bomb.xlsx", stream.getvalue())


def test_legacy_xlsx_rejects_untrusted_dimensions():
    import io

    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.append(["sku", "qty", "date"])
    ws.cell(1_048_576, 1, "end")
    stream = io.BytesIO()
    wb.save(stream)
    with pytest.raises(ValueError, match="rows|cells"):
        fi.parse_table("sparse.xlsx", stream.getvalue())


@pytest.mark.parametrize("xml", [
    '<worksheet><sheetData><row r="1"><c r="XFD1"><v>1</v></c></row></sheetData></worksheet>',
    '<worksheet><sheetData><row r="1"><c r="A1048576"><v>1</v></c></row></sheetData></worksheet>',
])
def test_sparse_cells_without_declared_dimensions_are_bounded(xml):
    import io
    import zipfile

    from app.services.integrations.file_limits import MAX_CELLS, validate_workbook
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("xl/worksheets/sheet1.xml", xml)
    with pytest.raises(ValueError, match="rows|columns|cells"):
        validate_workbook(stream.getvalue())


def test_custom_named_worksheet_cannot_skip_preflight():
    import io
    import zipfile

    from app.services.integrations.file_limits import validate_workbook
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("xl/worksheets/sheet1.xml", "<worksheet/>")
        archive.writestr("xl/worksheets/custom.xml", '<worksheet><dimension ref="A1:XFD1048576"/></worksheet>')
    with pytest.raises(ValueError, match="columns|rows|cells"):
        validate_workbook(stream.getvalue())


def test_sparse_dimensions_share_one_workbook_cell_budget():
    import io
    import zipfile

    from app.services.integrations.file_limits import MAX_CELLS, validate_workbook
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        # Each sheet is 1,000,000 cells, under the cap alone; together they exceed it.
        for index in range(MAX_CELLS // 1_000_000 + 1):
            archive.writestr(f"xl/worksheets/sheet{index + 1}.xml",
                             '<worksheet><dimension ref="A1:E200000"/></worksheet>')
    with pytest.raises(ValueError, match="cells"):
        validate_workbook(stream.getvalue())


def test_direct_csv_normalization_collisions_require_physical_column_review():
    with pytest.raises(ValueError, match="headers|column"):
        fi.parse_table("collision.csv", b"SKU,sku,qty,date\nA,B,1,2026-01-02\n")


def test_direct_excel_duplicate_headers_require_physical_column_review():
    import io

    from openpyxl import Workbook
    wb = Workbook()
    wb.active.append(["sku", "sku", "qty", "date"])
    wb.active.append(["A", "B", 1, "2026-01-02"])
    stream = io.BytesIO()
    wb.save(stream)
    with pytest.raises(ValueError, match="headers|column"):
        fi.parse_table("collision.xlsx", stream.getvalue())


def test_legacy_csv_rejects_extra_cells_instead_of_discarding():
    with pytest.raises(ValueError, match="header"):
        fi.parse_table("mismatch.csv", b"sku,qty,date\nA,2,2026-01-02,unmapped\n")


def test_reviewed_workbook_rejects_excessive_expansion():
    import io
    import zipfile

    from openpyxl import Workbook

    from app.services.integrations.import_layout import discover_tables
    wb = Workbook()
    wb.active.append(["sku", "qty", "date"])
    wb.active.append(["A", 2, "2026-01-02"])
    stream = io.BytesIO()
    wb.save(stream)
    with zipfile.ZipFile(stream, "a", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("custom/repeated.txt", b"x" * 200_000)
    with pytest.raises(ValueError, match="expansion"):
        discover_tables("bomb.xlsx", stream.getvalue(), "sales")


@pytest.mark.parametrize("parser", ["legacy", "reviewed", "v2"])
def test_all_csv_routes_enforce_row_bound(monkeypatch, parser):
    from app.services.integrations import file_limits
    from app.services.integrations.import_layout import discover_tables
    from app.services.integrations.v2.contracts import parse_v2_csv
    monkeypatch.setattr(file_limits, "MAX_ROWS", 2)
    raw = b"sku,qty,date\nA,2,2026-01-02\nB,3,2026-01-03\n"
    parse = {
        "legacy": lambda: fi.parse_table("data.csv", raw),
        "reviewed": lambda: discover_tables("data.csv", raw, "sales"),
        "v2": lambda: parse_v2_csv(raw),
    }[parser]
    with pytest.raises(ValueError, match="rows"):
        parse()


def test_import_sku_matching_is_casefolded_without_rewriting_known_code():
    rows = [{"_sku_code": "abc-1"}, {"_sku_code": "ABC-1"}, {"_sku_code": "new-1"}, {"_sku_code": "NEW-1"}]
    fi._resolve_sku_codes(rows, {"Abc-1": "known"})
    assert [row["_sku_code"] for row in rows] == ["Abc-1", "Abc-1", "new-1", "new-1"]


def test_existing_sku_case_collision_requires_explicit_repair():
    with pytest.raises(ValueError, match="case.*collision"):
        fi._resolve_sku_codes([{"_sku_code": "Abc-1"}], {"ABC-1": "first", "abc-1": "second"})


@pytest.mark.asyncio
async def test_product_import_preserves_archived_sku(app_role_db, make_tenant):
    from sqlalchemy import text

    from app.models.enums import IndustryCode
    tenant = await make_tenant()
    kwargs = {"db": app_role_db, "tenant_id": tenant, "industry": IndustryCode.fashion,
              "kind": "products", "headers": ["sku", "name"], "records": [{"sku": "ABC-1", "name": "Shirt"}]}
    await fi.import_rows(**kwargs)
    async with app_role_db.session(str(tenant)) as session:
        await session.execute(text("UPDATE skus SET is_active=false WHERE sku_code='ABC-1'"))
    await fi.import_rows(**kwargs)
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(text("SELECT is_active FROM skus WHERE sku_code='ABC-1'")) is False


@pytest.mark.asyncio
async def test_unknown_sales_sku_requires_explicit_creation_review(app_role_db, make_tenant):
    from sqlalchemy import text

    from app.models.enums import IndustryCode
    tenant = await make_tenant()
    kwargs = {"db": app_role_db, "tenant_id": tenant, "industry": IndustryCode.fashion,
              "kind": "sales", "headers": ["sku", "qty", "date"],
              "records": [{"sku": "NEW-1", "qty": "2", "date": "2026-01-02"}]}
    with pytest.raises(ValueError, match="new SKU"):
        await fi.import_rows(**kwargs)
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(text("SELECT count(*) FROM skus")) == 0
    stats = await fi.import_rows(**kwargs, allow_new_skus=True)
    assert stats["skus_created"] == 1


@pytest.mark.asyncio
async def test_case_variant_sales_uses_existing_sku(app_role_db, make_tenant):
    from sqlalchemy import text

    from app.models.enums import IndustryCode
    tenant = await make_tenant()
    await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion,
                         kind="products", headers=["sku", "name"], records=[{"sku": "ABC-1", "name": "Shirt"}])
    stats = await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion,
                                 kind="sales", headers=["sku", "qty", "date"],
                                 records=[{"sku": "abc-1", "qty": "2", "date": "2026-01-02"}])
    assert stats["skus_created"] == 0
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(text("SELECT count(*) FROM skus")) == 1


@pytest.mark.asyncio
async def test_review_lists_new_codes_and_requires_explicit_consent(app_role_db):
    from test_import_confirmation import SECRET, seed

    from app.services.integrations.import_review import analyze_import, confirm_import
    ctx = await seed(app_role_db)
    raw = b"sku,qty,date\nNEW-1,2,2026-01-02\n"
    analysis = await analyze_import(app_role_db, None, ctx, SECRET, "sales.csv", raw, "sales")
    table = analysis["tables"][0]
    assert table["new_skus"] == ["NEW-1"]
    assert table["new_sku_count"] == 1
    selection = [{"id": table["id"], "mapping": table["mapping"]}]
    with pytest.raises(ValueError, match="new SKU"):
        await confirm_import(app_role_db, ctx, SECRET, "sales.csv", raw, "sales", analysis["analysis_token"], selection)
    selection[0]["allow_new_skus"] = True
    result = await confirm_import(app_role_db, ctx, SECRET, "sales.csv", raw, "sales", analysis["analysis_token"], selection)
    assert result["skus_created"] == 1


@pytest.mark.asyncio
async def test_low_level_sku_creation_requires_explicit_authority():
    from unittest.mock import AsyncMock
    session = AsyncMock()
    with pytest.raises(ValueError, match="new SKU"):
        await fi._get_or_create_sku(session, "tenant", "fashion", "UNKNOWN", {}, "product")
    session.execute.assert_not_called()


@pytest.mark.asyncio
async def test_conflicting_period_rows_roll_back_entire_sales_file(app_role_db, make_tenant):
    from sqlalchemy import text

    from app.models.enums import IndustryCode
    tenant = await make_tenant()
    with pytest.raises(ValueError, match="duplicate period"):
        await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion,
                             kind="sales", headers=["sku", "qty", "date"], allow_new_skus=True,
                             identity="period", records=[
                                 {"sku": "A", "qty": "2", "date": "2026-01-02"},
                                 {"sku": "A", "qty": "3", "date": "2026-01-02"},
                                 {"sku": "B", "qty": "5", "date": "2026-01-02"},
                             ])
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(text("SELECT count(*) FROM historical_sales")) == 0
        assert await session.scalar(text("SELECT count(*) FROM skus")) == 0


@pytest.mark.asyncio
async def test_currency_mismatch_rolls_back_entire_sales_file(app_role_db, make_tenant):
    from sqlalchemy import text

    from app.models.enums import IndustryCode
    tenant = await make_tenant()
    await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion,
                         kind="products", headers=["sku", "name", "currency"],
                         records=[{"sku": "A", "name": "Shirt", "currency": "INR"}])
    with pytest.raises(ValueError, match="currenc"):
        await fi.import_rows(db=app_role_db, tenant_id=tenant, industry=IndustryCode.fashion,
                             kind="sales", headers=["sku", "qty", "date", "currency"], records=[
                                 {"sku": "A", "qty": "2", "date": "2026-01-02", "currency": "INR"},
                                 {"sku": "A", "qty": "3", "date": "2026-01-03", "currency": "USD"},
                             ])
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(text("SELECT count(*) FROM historical_sales")) == 0


def test_workbook_entities_rejected_before_library_load(monkeypatch):
    import io
    import zipfile

    import openpyxl
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "types")
        archive.writestr("xl/worksheets/sheet1.xml", '<!DOCTYPE worksheet [<!ENTITY x "A">]><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&x;</t></is></c></row></sheetData></worksheet>')
    monkeypatch.setattr(openpyxl, "load_workbook", lambda *a, **kw: pytest.fail("entity reached openpyxl"))
    with pytest.raises(ValueError, match="Invalid Excel workbook"):
        fi.parse_table("entities.xlsx", stream.getvalue())


@pytest.mark.asyncio
async def test_low_level_sku_lookup_resolves_case_variants_without_creation():
    from unittest.mock import AsyncMock
    session = AsyncMock()
    result = await fi._get_or_create_sku(session, "tenant", "fashion", "abc-1", {"ABC-1": "known-id"}, "product")
    assert result == "known-id"
    session.execute.assert_not_called()


def test_numeric_dates_cannot_silently_mix_orders_in_one_file():
    from app.services.integrations.import_dates import resolve_dates
    with pytest.raises(ValueError, match="date order"):
        resolve_dates([{"date": "01/13/2026"}, {"date": "14/01/2026"}], "date", None)


def test_legacy_duplicate_headers_require_physical_column_review():
    with pytest.raises(ValueError, match="header"):
        fi.parse_table("duplicate.csv", b"sku,qty,qty,date\nA,1,999,2026-01-02\n")
