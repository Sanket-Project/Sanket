"""Pure, company-wide buying sheet built from recorded planning inputs."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from math import ceil
from os.path import commonprefix
from typing import Literal

import structlog

from app.services.decision_engine import Decision
from app.services.fashion_sizes import normalize_size, size_rank

MIN_SALES_SKUS = 12
IMPORTED_STYLE_SHARE = 0.8
HORIZONS = (30, 40, 45)
DEFAULT_HORIZON = 45
BROKEN_COVER_DAYS = 7
METRICS = ("sold", "forecast", "in_stock", "to_order")
NOT_SPECIFIED = "Not specified"
log = structlog.get_logger(__name__)

CostReason = Literal["missing_cost", "mixed_currency", "unknown_units"]


@dataclass(frozen=True, slots=True)
class SkuInput:
    sku_id: str
    sku_code: str
    product_id: str
    name: str
    category: str
    colour: str | None
    size: str | None
    sold: float
    units_90: float
    first_sale: datetime | None
    weekly_forecast: tuple[float, ...] | None
    in_stock: float | None
    on_order: float | None
    stock_stale: bool
    evaluated: bool
    unit_cost: float | None = None
    currency: str | None = None


@dataclass(frozen=True, slots=True)
class LockInput:
    lock_id: str
    product_id: str
    colour: str
    quantities: dict[str, int]
    skipped_sizes: tuple[str, ...]
    horizon_days: int
    expected_on: date
    locked_by: str
    locked_at: datetime


@dataclass(frozen=True, slots=True)
class SheetInputs:
    skus: tuple[SkuInput, ...]
    forecast_run_id: str | None
    forecast_completed_at: datetime | None
    forecast_reason: str | None = None
    decisions: tuple[Decision, ...] = ()
    min_confidence_to_act: int = 60
    locks: tuple[LockInput, ...] = ()
    sample_data: bool = False


@dataclass(frozen=True, slots=True)
class Totals:
    sold: float
    forecast: float
    in_stock: float
    to_order: float
    partial: bool
    partial_metrics: tuple[str, ...]
    unknown_metrics: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class SizeCell:
    sku_id: str | None
    sku_code: str | None
    sku_ids: tuple[str, ...]
    sku_codes: tuple[str, ...]
    sold: float
    forecast: float | None
    in_stock: float | None
    # Net is whole units: net_to_produce always rounds up to an int.
    to_order: int | None
    on_order: float | None
    status: str
    broken: str | None = None
    stale: bool = False


@dataclass(frozen=True, slots=True)
class ColourBlock:
    colour: str
    cells: dict[str, SizeCell]
    totals: Totals


@dataclass(frozen=True, slots=True)
class StyleBlock:
    product_id: str
    name: str
    category: str
    style_code: str | None
    rank: int
    score: float
    push: bool
    check_first: bool
    sizes: tuple[str, ...]
    colours: tuple[ColourBlock, ...]
    totals: Totals


@dataclass(frozen=True, slots=True)
class LockedColour:
    lock_id: str
    product_id: str
    name: str
    style_code: str | None
    colour: str
    quantities: dict[str, int]
    skipped_sizes: tuple[str, ...]
    horizon_days: int
    expected_on: date
    locked_by: str
    locked_at: datetime
    overdue: bool


@dataclass(frozen=True, slots=True)
class PlanSummary:
    """The buy plan in a few numbers, over unlocked Winning and Moderate colours."""

    units_to_make: int
    demand: int
    from_stock: int
    from_on_order: int
    surplus: int
    articles_to_make: int
    colours_to_make: int
    sold_out_sizes: int
    low_sizes: int
    unknown_sizes: int
    cost: float | None
    cost_currency: str | None
    sizes_missing_cost: int
    cost_reason: CostReason | None


@dataclass(frozen=True, slots=True)
class BuyingSheet:
    generated_at: datetime
    forecast_run_id: str | None
    forecast_completed_at: datetime | None
    state: str
    reason: str | None
    coverage: dict[str, int]
    settings: dict[str, int]
    winning: tuple[StyleBlock, ...]
    moderate: tuple[StyleBlock, ...]
    horizon: int = DEFAULT_HORIZON
    in_production: tuple[LockedColour, ...] = ()
    slow_moving: tuple[StyleBlock, ...] = ()
    sample_data: bool = False
    summary: PlanSummary | None = None


def load_settings(tenant_settings: dict | None) -> tuple[int, int]:
    raw = (tenant_settings or {}).get("buying_sheet", {})
    if isinstance(raw, dict):
        counts = raw.get("winning_count", 35), raw.get("moderate_count", 100)
        if all(type(n) is int and n > 0 for n in counts):
            return counts
    log.warning("buying_sheet.settings.invalid")
    return 35, 100


def forecast_for_days(weekly: Sequence[float], days: int) -> float | None:
    """Sum weekly demand by the day; a forecast shorter than ``days`` is unknown."""
    weeks = ceil(days / 7)
    if len(weekly) < weeks:
        return None
    return sum(value * min(7, days - 7 * i) / 7 for i, value in enumerate(weekly[:weeks]))


def net_to_produce(forecast: float, in_stock: float, on_order: float) -> int:
    return ceil(round(max(0.0, forecast - in_stock - on_order), 6))


def shown_forecast(value: float) -> int:
    """Forecast as the sheet shows it: rounded up, like Net, so the rows add up."""
    return ceil(round(value, 6))


def _unit_cost(
    cell: SizeCell, costs: Mapping[str, tuple[float | None, str | None]]
) -> tuple[float, str] | None:
    """A merged cell has one cost only when every SKU in it agrees."""
    found = {costs.get(sid, (None, None)) for sid in cell.sku_ids}
    if len(found) != 1:
        return None
    unit, currency = next(iter(found))
    return (unit, currency) if unit is not None and currency else None


def plan_summary(
    styles: Sequence[StyleBlock], costs: Mapping[str, tuple[float | None, str | None]]
) -> PlanSummary:
    """Totals for the buy plan; unknown cells are counted, never added as 0.

    Per known cell, from stock + from on order + Net equals the displayed demand
    when stock and on-order are whole numbers, as they are for unit stock.
    """
    demand = stock = order = surplus = 0.0
    make = articles = colours = sold_out = low = unknown = missing = known = 0
    spend, currencies = 0.0, set()
    for style in styles:
        style_make = 0
        for colour in style.colours:
            colour_make = 0
            for cell in colour.cells.values():
                sold_out += cell.broken == "red"
                low += cell.broken == "amber"
                if cell.to_order is None:
                    unknown += 1
                    continue
                known += 1
                need = shown_forecast(cell.forecast or 0)
                on_hand, inbound = cell.in_stock or 0, cell.on_order or 0
                covered = min(on_hand, need)
                demand += need
                stock += covered
                order += min(inbound, need - covered)
                surplus += max(0.0, on_hand + inbound - need)
                colour_make += cell.to_order
                if cell.to_order > 0:
                    unit = _unit_cost(cell, costs)
                    if unit is None:
                        missing += 1
                    else:
                        spend += cell.to_order * unit[0]
                        currencies.add(unit[1])
            colours += colour_make > 0
            style_make += colour_make
        make += style_make
        articles += style_make > 0
    reason: CostReason | None = (
        "missing_cost"
        if missing
        else "mixed_currency"
        if len(currencies) > 1
        # No size could be worked out, so "nothing to buy" would be a guess.
        else "unknown_units"
        if unknown and not known
        else None
    )
    return PlanSummary(
        units_to_make=make,
        demand=round(demand),
        from_stock=round(stock),
        from_on_order=round(order),
        surplus=round(surplus),
        articles_to_make=articles,
        colours_to_make=colours,
        sold_out_sizes=sold_out,
        low_sizes=low,
        unknown_sizes=unknown,
        cost=None if reason else round(spend, 2),
        cost_currency=None if reason else next(iter(currencies), None),
        sizes_missing_cost=missing,
        cost_reason=reason,
    )


def broken_state(sold: float, in_stock: float | None) -> str | None:
    if in_stock is None or sold <= 0:
        return None
    if in_stock == 0:
        return "red"
    return "amber" if in_stock < sold / 30 * BROKEN_COVER_DAYS else None


def colour_label(raw: str | None) -> str:
    return (raw or "").strip().title() or NOT_SPECIFIED


def _totals(raw: list[SizeCell], shown: list[SizeCell]) -> Totals:
    """Sum raw SKUs, but Net from the displayed cells, because Net is decided per size."""

    def cells(key):
        return shown if key == "to_order" else raw

    def known(key):
        return [v for c in cells(key) if (v := getattr(c, key)) is not None]

    partial = tuple(key for key in METRICS if len(known(key)) < len(cells(key)))
    return Totals(
        **{key: sum(known(key)) for key in METRICS},
        partial=bool(partial),
        partial_metrics=partial,
        unknown_metrics=tuple(key for key in METRICS if not known(key)),
    )


def _combine(cells: list[SizeCell]) -> SizeCell:
    def total(key):
        values = [getattr(c, key) for c in cells]
        return None if any(v is None for v in values) else sum(values)

    status = next(
        (
            s
            for s in ("no_forecast", "short_forecast", "stock_stale")
            if any(c.status == s for c in cells)
        ),
        "ok",
    )
    values = {key: total(key) for key in (*METRICS, "on_order")}
    stale = any(c.stale for c in cells)
    if status == "ok":
        values["to_order"] = net_to_produce(
            values["forecast"], values["in_stock"], values["on_order"]
        )
    return SizeCell(
        sku_id=cells[0].sku_id if len(cells) == 1 else None,
        sku_code=cells[0].sku_code if len(cells) == 1 else None,
        # Every input here is a single-SKU cell from _cell, so this lists each SKU once.
        sku_ids=tuple(sid for c in cells for sid in c.sku_ids),
        sku_codes=tuple(code for c in cells for code in c.sku_codes),
        **values,
        status=status,
        broken=None if stale else broken_state(values["sold"], values["in_stock"]),
        stale=stale,
    )


def _cell(s: SkuInput, horizon: int) -> SizeCell:
    forecast = None if s.weekly_forecast is None else forecast_for_days(s.weekly_forecast, horizon)
    status = (
        "no_forecast"
        if s.weekly_forecast is None or (not s.evaluated and not s.stock_stale)
        else "short_forecast"
        if forecast is None
        else "stock_stale"
        if s.stock_stale
        else "ok"
    )
    to_order = None
    if status == "ok":
        # "ok" means a full forecast and fresh stock; the loader only marks stock fresh
        # when it found a stock level, so both stock numbers are known here.
        assert forecast is not None
        assert s.in_stock is not None
        assert s.on_order is not None
        to_order = net_to_produce(forecast, s.in_stock, s.on_order)
    return SizeCell(
        s.sku_id,
        s.sku_code,
        (s.sku_id,),
        (s.sku_code,),
        s.sold,
        forecast if status not in {"no_forecast", "short_forecast"} else None,
        s.in_stock,
        to_order,
        s.on_order,
        status,
        None if s.stock_stale else broken_state(s.sold, s.in_stock),
        s.stock_stale,
    )


def _style_code(rows: list[SkuInput]) -> str | None:
    return commonprefix([s.sku_code for s in rows]).rstrip(" -_/.:") or None


def _style_block(
    rows: list[SkuInput],
    *,
    rank: int,
    score: float,
    push: bool,
    check_first: bool,
    horizon: int,
    locked_colours: set[str],
) -> tuple[StyleBlock, list[SizeCell]] | None:
    variants: dict[str, dict[str, list[SizeCell]]] = defaultdict(lambda: defaultdict(list))
    raw_cells = []
    for s in sorted(rows, key=lambda s: (s.sku_code, s.sku_id)):
        colour = colour_label(s.colour)
        if colour in locked_colours:
            continue
        cell = _cell(s, horizon)
        variants[colour][normalize_size(s.size) or NOT_SPECIFIED].append(cell)
        raw_cells.append(cell)
    if not raw_cells:
        return None
    colours = []
    for colour, buckets in sorted(variants.items()):
        combined = {size: _combine(cells) for size, cells in buckets.items()}
        raw = [cell for cells in buckets.values() for cell in cells]
        colours.append(ColourBlock(colour, combined, _totals(raw, list(combined.values()))))
    sizes = tuple(
        sorted(
            {size for buckets in variants.values() for size in buckets},
            key=lambda size: (size_rank(size), size),
        )
    )
    block = StyleBlock(
        rows[0].product_id,
        rows[0].name,
        rows[0].category,
        _style_code(rows),
        rank,
        score,
        push,
        check_first,
        sizes,
        tuple(colours),
        _totals(raw_cells, [cell for colour in colours for cell in colour.cells.values()]),
    )
    return block, raw_cells


def _in_production(
    inputs: SheetInputs, grouped: dict[str, list[SkuInput]], now: datetime
) -> tuple[LockedColour, ...]:
    return tuple(
        LockedColour(
            lock.lock_id,
            lock.product_id,
            grouped[lock.product_id][0].name
            if lock.product_id in grouped
            else "Unavailable article",
            _style_code(grouped[lock.product_id]) if lock.product_id in grouped else None,
            lock.colour,
            lock.quantities,
            lock.skipped_sizes,
            lock.horizon_days,
            lock.expected_on,
            lock.locked_by,
            lock.locked_at,
            lock.expected_on < now.date(),
        )
        for lock in sorted(inputs.locks, key=lambda lock: (lock.expected_on, lock.lock_id))
    )


def build_sheet(
    inputs: SheetInputs,
    *,
    winning_count: int,
    moderate_count: int,
    now: datetime,
    horizon: int = DEFAULT_HORIZON,
) -> BuyingSheet:
    grouped: dict[str, list[SkuInput]] = defaultdict(list)
    for sku in inputs.skus:
        grouped[sku.product_id].append(sku)

    state, reason = "ready", None
    if inputs.forecast_reason or inputs.forecast_run_id is None:
        state, reason = "no_forecast", inputs.forecast_reason or "Generate a forecast first."
    elif sum(s.units_90 > 0 for s in inputs.skus) < MIN_SALES_SKUS:
        state, reason = (
            "no_sales",
            "Import item-level sales for at least 12 active SKUs in the last 90 days.",
        )
    elif any(
        rows[0].category == "Imported" and len(rows) > len(inputs.skus) * IMPORTED_STYLE_SHARE
        for rows in grouped.values()
    ):
        state, reason = (
            "no_styles",
            "Styles are not set up. Organize imported items into products in Integrations.",
        )

    settings = {"winning_count": winning_count, "moderate_count": moderate_count}
    coverage = {"sheet_skus": 0, "forecast_skus": 0, "stock_skipped": 0, "missing_variant": 0}
    if state != "ready":
        return BuyingSheet(
            now,
            inputs.forecast_run_id,
            inputs.forecast_completed_at,
            state,
            reason,
            coverage,
            settings,
            (),
            (),
            horizon,
            _in_production(inputs, grouped, now),
            sample_data=inputs.sample_data,
        )

    ranked = []
    for pid, rows in grouped.items():
        units = sum(s.units_90 for s in rows)
        first = min((s.first_sale for s in rows if s.first_sale is not None), default=None)
        if units <= 0 or first is None:
            continue
        score = units / max(4, (now - first).total_seconds() / (7 * 86400))
        ranked.append((score, units, rows[0].name, pid, rows))
    ranked.sort(key=lambda r: (-r[0], -r[1], r[2], r[3]))
    excess, check = set(), set()
    for d in inputs.decisions:
        if d.kind == "purchase_order" and d.confidence < inputs.min_confidence_to_act:
            check.add(d.sku_id)
        elif d.kind == "excess_stock":
            excess.add(d.sku_id)

    locked_by_product: dict[str, set[str]] = defaultdict(set)
    for lock in inputs.locks:
        locked_by_product[lock.product_id].add(lock.colour)

    cutoff = winning_count + moderate_count
    winning: list[StyleBlock] = []
    moderate: list[StyleBlock] = []
    slow: list[StyleBlock] = []
    for rank, (score, _, _, pid, rows) in enumerate(ranked, 1):
        ids = {s.sku_id for s in rows}
        built = _style_block(
            rows,
            rank=rank,
            score=score,
            # Locks hold their rank, so releasing one never reshuffles the tiers.
            push=winning_count < rank <= cutoff and bool(ids & excess),
            check_first=rank <= cutoff and bool(ids & check),
            horizon=horizon,
            locked_colours=locked_by_product[pid],
        )
        if built is None:
            continue
        block, cells = built
        if rank > cutoff:
            slow.append(block)
            continue
        (winning if rank <= winning_count else moderate).append(block)
        coverage["sheet_skus"] += len(cells)
        coverage["forecast_skus"] += sum(
            c.status not in {"no_forecast", "short_forecast"} for c in cells
        )
        coverage["stock_skipped"] += sum(c.status == "stock_stale" for c in cells)
        coverage["missing_variant"] += sum(
            colour_label(s.colour) == NOT_SPECIFIED or normalize_size(s.size) is None
            for s in rows
            if colour_label(s.colour) not in locked_by_product[pid]
        )

    ranked_ids = {r[3] for r in ranked}
    unsold = sorted(
        (rows for pid, rows in grouped.items() if pid not in ranked_ids),
        key=lambda rows: (rows[0].name, rows[0].product_id),
    )
    next_rank = len(ranked)
    for rows in unsold:
        if sum(s.in_stock or 0 for s in rows) <= 0:
            continue
        next_rank += 1
        built = _style_block(
            rows,
            rank=next_rank,
            score=0,
            push=False,
            check_first=False,
            horizon=horizon,
            locked_colours=locked_by_product[rows[0].product_id],
        )
        if built is not None:
            slow.append(built[0])

    return BuyingSheet(
        now,
        inputs.forecast_run_id,
        inputs.forecast_completed_at,
        state,
        reason,
        coverage,
        settings,
        tuple(winning),
        tuple(moderate),
        horizon,
        _in_production(inputs, grouped, now),
        tuple(slow),
        inputs.sample_data,
        summary=plan_summary(
            (*winning, *moderate), {s.sku_id: (s.unit_cost, s.currency) for s in inputs.skus}
        ),
    )
