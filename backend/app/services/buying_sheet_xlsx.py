"""Procurement file: the same buying sheet as the JSON API, as flat rows."""

import csv
from io import BytesIO, StringIO

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font, PatternFill

from app.services.buying_sheet import BuyingSheet
from app.services.fashion_sizes import size_rank
from app.services.spreadsheet import _spreadsheet_cell

MAX_ROWS = 1_048_576
MAX_COLUMNS = 16_384
SKIP_REASONS = {
    "no_forecast": "No forecast",
    "short_forecast": "Forecast too short",
    "stock_stale": "Stock out of date",
}


def procurement_rows(sheet: BuyingSheet) -> tuple[list[str], list[list], list[list[str]]]:
    """Sizes in order, one row per colour that needs stock, and what could not be calculated."""
    needed_rows = []
    skipped: list[list[str]] = []
    for style in (*sheet.winning, *sheet.moderate):
        for colour in style.colours:
            needed = {size: cell.to_order for size, cell in colour.cells.items() if cell.to_order}
            first = next(iter(colour.cells.values()))
            code = style.style_code or first.sku_codes[0]
            if needed:
                needed_rows.append((code, style.name, colour.colour, needed))
            skipped.extend(
                [style.name, colour.colour, ", ".join(cell.sku_codes), SKIP_REASONS[cell.status]]
                for cell in colour.cells.values()
                if cell.status != "ok"
            )
    sizes = sorted(
        {size for *_, needed in needed_rows for size in needed}, key=lambda s: (size_rank(s), s)
    )
    rows = [
        [code, name, colour, *[needed.get(size) for size in sizes], sum(needed.values())]
        for code, name, colour, needed in needed_rows
    ]
    return sizes, rows, skipped


def _clean(value):
    """A control character in an imported name must not fail the whole file."""
    cell = _spreadsheet_cell(value)
    return ILLEGAL_CHARACTERS_RE.sub("", cell) if isinstance(cell, str) else cell


def _notes(sheet: BuyingSheet, skipped: list[list[str]]) -> list[list]:
    return [
        ["Generated at (UTC)", sheet.generated_at.isoformat()],
        [
            "Forecast completed at",
            sheet.forecast_completed_at.isoformat()
            if sheet.forecast_completed_at
            else "No forecast",
        ],
        ["Horizon", f"{sheet.horizon} days"],
        [
            "Quantity",
            "Forecast minus current stock minus on order, rounded up per size, never below 0.",
        ],
        ["On order", "Units reported as inbound. A source that reports none counts as 0."],
        ["Left out", "Articles in production, and colours that need no stock."],
        [],
        ["Could not be calculated: check before ordering"],
        ["Article", "Colour", "SKU codes", "Reason"],
        *(skipped or [["None"]]),
    ]


def render_procurement_xlsx(sheet: BuyingSheet) -> bytes:
    sizes, rows, skipped = procurement_rows(sheet)
    wb = Workbook()
    wb.remove(wb.active)

    def append(ws, values):
        if ws.max_row >= MAX_ROWS or len(values) > MAX_COLUMNS:
            raise ValueError("Procurement sheet exceeds Excel limits; no rows were truncated.")
        if any(isinstance(v, str) and len(_spreadsheet_cell(v)) > 32767 for v in values):
            raise ValueError("Procurement sheet text exceeds the Excel cell limit.")
        ws.append([_clean(v) for v in values])

    ws = wb.create_sheet("Procurement")
    append(ws, ["SKU", "Article Name", "Color", *sizes, "Total Qty to Produce"])
    for cell in ws[1]:
        cell.fill = PatternFill("solid", fgColor="22C55E")
        cell.font = Font(bold=True, color="052E16")
    for row in rows:
        append(ws, row)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    ws.column_dimensions["A"].width = 16
    ws.column_dimensions["B"].width = 42
    ws.column_dimensions["C"].width = 16

    ws = wb.create_sheet("Notes")
    for values in _notes(sheet, skipped):
        append(ws, values)
    ws.column_dimensions["A"].width = 34
    ws.column_dimensions["B"].width = 70
    ws.column_dimensions["C"].width = 40
    ws.column_dimensions["D"].width = 24
    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def render_procurement_csv(sheet: BuyingSheet) -> bytes:
    sizes, rows, _ = procurement_rows(sheet)
    buffer = StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["SKU", "Article Name", "Color", *sizes, "Total Qty to Produce"])
    writer.writerows([_clean(v) for v in row] for row in rows)
    return buffer.getvalue().encode("utf-8-sig")
