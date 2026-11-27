import csv
from dataclasses import replace
from io import BytesIO, StringIO

import openpyxl
import pytest
from test_buying_sheet import build, lock, sku

from app.services.buying_sheet_xlsx import render_procurement_csv, render_procurement_xlsx
from app.services.spreadsheet import _spreadsheet_cell


def workbook(sheet):
    return openpyxl.load_workbook(BytesIO(render_procurement_xlsx(sheet)))


def test_flat_structure_numbers_and_size_union():
    rows = [sku(0), sku(100, product_id="0", size="XS", sku_code="STY-0-XS")]
    rows += [sku(i) for i in range(1, 12)]
    wb = workbook(build(rows))
    assert wb.sheetnames == ["Procurement", "Notes"]
    ws = wb["Procurement"]
    assert [c.value for c in ws[1]] == [
        "SKU",
        "Article Name",
        "Color",
        "XS",
        "M",
        "Total Qty to Produce",
    ]
    assert ws.freeze_panes == "A2"
    assert ws.auto_filter.ref
    assert ws["E2"].value == 28
    assert ws["E2"].data_type == "n"
    assert ws["F2"].value == 56


def test_zero_net_is_left_out():
    sheet = build([sku(i, in_stock=999) for i in range(12)])
    assert workbook(sheet)["Procurement"].max_row == 1


def test_locked_colour_is_left_out():
    rows = [sku(i, colour=f"C{i}") for i in range(12)]
    plain = workbook(build(rows))["Procurement"].max_row
    locked = build(rows, locks=(lock("3", "C3"),))
    ws = workbook(locked)["Procurement"]
    assert ws.max_row == plain - 1
    assert "C3" not in [row[2].value for row in ws.iter_rows(min_row=2)]


def test_unknown_goes_to_notes_never_silently_missing():
    rows = [sku(i) for i in range(12)]
    rows[0] = replace(rows[0], stock_stale=True, evaluated=False)
    rows[1] = replace(rows[1], weekly_forecast=(1.0,))
    wb = workbook(build(rows))
    notes = [str(c.value) for row in wb["Notes"] for c in row]
    assert "Stock out of date" in notes
    assert "Forecast too short" in notes
    assert any("STY-0-M" in value for value in notes)
    assert any("45 days" in value for value in notes)


def test_csv_matches_xlsx_rows():
    sheet = build()
    rows = list(csv.reader(StringIO(render_procurement_csv(sheet).decode("utf-8-sig"))))
    ws = workbook(sheet)["Procurement"]
    assert len(rows) == ws.max_row
    assert rows[0] == [c.value for c in ws[1]]
    assert rows[1][-1] == str(ws.cell(2, ws.max_column).value)


@pytest.mark.parametrize("value", ["=1+1", "\t@SUM(1)", "-1", "+2", "plain"])
def test_every_string_stays_literal(value):
    sheet = build([sku(i, name=value, colour=value, sku_code=value) for i in range(12)])
    wb = workbook(sheet)
    assert _spreadsheet_cell(value) == (value if value == "plain" else "'" + value)
    assert all(c.data_type != "f" for ws in wb for row in ws for c in row)
    assert "=1+1\r\n" not in render_procurement_csv(sheet).decode("utf-8-sig")


def test_more_than_ten_thousand_rows_are_not_truncated():
    sheet = build()
    sheet = replace(
        sheet, winning=tuple(replace(sheet.winning[0], rank=i) for i in range(12_000))
    )
    assert workbook(sheet)["Procurement"].max_row == 12_001 + len(sheet.moderate)


def test_overflow_fails_explicitly(monkeypatch):
    from app.services import buying_sheet_xlsx

    monkeypatch.setattr(buying_sheet_xlsx, "MAX_ROWS", 5)
    with pytest.raises(ValueError, match="Excel"):
        render_procurement_xlsx(build())


def test_control_characters_do_not_break_the_file():
    sheet = build([sku(i, name="Kurti\x0b One") for i in range(12)])
    assert workbook(sheet)["Procurement"]["B2"].value == "Kurti One"
