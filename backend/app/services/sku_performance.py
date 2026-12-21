"""Good / Mid / Low sales-speed groups (SKU board spec section 3). Pure: no database."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

WINDOW_DAYS = 90
MIN_WEEKS = 4.0
MAX_WEEKS = WINDOW_DAYS / 7
NEW_SKU_DAYS = 28
MIN_RANKED = 5
GOOD_CUTOFF = 0.20
MID_CUTOFF = 0.70


@dataclass(frozen=True, slots=True)
class SkuSales:
    sku_id: str
    units_90: float
    first_sale: datetime | None
    available_units: float | None  # None: no stock record, which is not the same as none left
    created_at: datetime | None


@dataclass(frozen=True, slots=True)
class SkuRank:
    group: str
    units_per_week: float
    faster_than_pct: int | None = None
    no_recent_sales: bool = False


@dataclass(frozen=True, slots=True)
class Ranking:
    ranks: dict[str, SkuRank]
    ranked_count: int
    hidden_no_stock_no_sales: int

    @property
    def too_few(self) -> bool:
        return self.ranked_count < MIN_RANKED


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def sales_speed(units_90: float, first_sale: datetime | None, now: datetime) -> float:
    """Units a week over the window, held between 4 weeks and the full 90 days."""
    weeks = (now - _utc(first_sale)).total_seconds() / (7 * 86400) if first_sale else MAX_WEEKS
    return units_90 / min(MAX_WEEKS, max(MIN_WEEKS, weeks))


def _is_new(row: SkuSales, now: datetime) -> bool:
    started = row.first_sale or row.created_at
    return started is not None and _utc(started) > now - timedelta(days=NEW_SKU_DAYS)


def rank_skus(rows: Iterable[SkuSales], now: datetime) -> Ranking:
    ranks: dict[str, SkuRank] = {}
    sold: list[tuple[float, SkuSales]] = []
    hidden = 0
    for row in rows:
        if _is_new(row, now):
            ranks[row.sku_id] = SkuRank("new", sales_speed(row.units_90, row.first_sale, now))
        elif row.units_90 > 0:
            sold.append((sales_speed(row.units_90, row.first_sale, now), row))
        elif row.available_units is None or row.available_units > 0:
            ranks[row.sku_id] = SkuRank("low", 0.0, no_recent_sales=True)
        else:
            hidden += 1

    sold.sort(key=lambda item: -item[0])
    count = len(sold)
    first_at: dict[float, int] = {}
    last_at: dict[float, int] = {}
    for index, (speed, _) in enumerate(sold):
        first_at.setdefault(speed, index)
        last_at[speed] = index
    for speed, row in sold:
        position = first_at[speed] / count
        group = "good" if position < GOOD_CUTOFF else "mid" if position < MID_CUTOFF else "low"
        slower = count - last_at[speed] - 1
        ranks[row.sku_id] = SkuRank(group, speed, round(slower / count * 100))
    return Ranking(ranks, count, hidden)
