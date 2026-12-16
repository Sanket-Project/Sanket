"""Excel copy of the SKU board. Every SKU, in the same order as the page.

The page shows Good / Mid / Low groups. A shop with too few SKUs to rank has no groups on the page,
so its file has one list, labelled "Not ranked", in the page's order.
"""

from __future__ import annotations

import io
import uuid
from datetime import UTC, datetime

import openpyxl
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.services.coverage import coverage
from app.services.forecast_board import GROUPS, load_inputs, ordered_ids, recent_weeks, trend_pct
from app.services.sku_advice import with_cover
from app.services.spreadsheet import _spreadsheet_cell

HEADERS = (
    "Group",
    "Product",
    "SKU",
    "Units per week",
    "Trend",
    "Advice",
    "Reason",
    "Days of stock",
)
_LABELS = {
    "good": "Good",
    "mid": "Mid",
    "low": "Low",
    "new": "Too new to rank",
    "unranked": "Not ranked",
}


def _text(value: str | None) -> str | None:
    """Text that users or products typed: drop characters Excel cannot store, then escape formulas."""
    if value is None:
        return None
    return _spreadsheet_cell(ILLEGAL_CHARACTERS_RE.sub("", value))


async def board_workbook(
    session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, now: datetime | None = None
) -> bytes:
    now = now or datetime.now(UTC)
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = "SKU board"
    sheet.append(HEADERS)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
    inputs = await load_inputs(session, tenant_id=tenant_id, industry=industry, now=now)
    if inputs.run is not None:
        if inputs.company.ranking.too_few:
            ids = [("unranked", sid) for sid in ordered_ids(inputs, "all", "", False, None)]
        else:
            ids = [
                (group, sid)
                for group in GROUPS
                for sid in ordered_ids(inputs, group, "", False, None)
            ]
        meta = [inputs.company.meta[sid] for _, sid in ids]
        uuids = [item.sku_id for item in meta]
        cover = (
            await coverage(session, tenant_id=tenant_id, industry=industry, now=now, sku_ids=uuids)
            if uuids
            else {"skus": []}
        )
        days = {item["sku_id"]: item["sku_wide"]["cover_days"] for item in cover["skus"]}
        history = await recent_weeks(session, tenant_id, IndustryCode(industry), meta, now)
        for (group, sid), item in zip(ids, meta, strict=True):
            advice = with_cover(inputs.advice[sid], days.get(sid))
            trend = trend_pct(history.get(item.sku_id, []))
            name = f"{item.product_name}, {item.variant}" if item.variant else item.product_name
            # Only text that users or products typed goes through _text. The trend is built here as "+12%".
            sheet.append(
                [
                    _LABELS[group],
                    _text(name),
                    _text(item.sku_code),
                    round(inputs.company.ranking.ranks[sid].units_per_week, 1),
                    None if trend is None else f"{trend:+d}%",
                    _text(advice.text),
                    _text(advice.note),
                    None if days.get(sid) is None else round(days[sid]),
                ]
            )
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()
