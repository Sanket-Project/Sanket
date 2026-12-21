"""Read-only comparison of uploaded orders with Sanket's replenishment policy."""

from __future__ import annotations

import csv
import io
import math
import re
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from typing import Any, TypedDict

from pydantic import BaseModel, Field, ValidationError

from app.core.calendar import WEEK, current_week_start
from app.services import decision_engine

MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_SKUS = 100
MIN_WEEKS = 52
MAX_WEEKS = 104
AUDIT_WEEKS = 8
MAX_HORIZON_WEEKS = 26
DAYS_PER_WEEK = WEEK.days
POLICY = decision_engine.PolicyConfig(review_period_days=DAYS_PER_WEEK)
MAX_NUMBER = 1_000_000_000
REQUIRED_COLUMNS = {
    "sku_id",
    "week",
    "units_sold",
    "baseline_order_units",
    "opening_stock_units",
    "lead_time_days",
    "unit_cost",
    "currency",
}


class AuditInputError(ValueError):
    """The supplied CSV does not contain a usable replay cohort."""


class AuditForecastError(ValueError):
    """The forecast service did not return a complete usable cohort."""


@dataclass(frozen=True, slots=True)
class WeeklySales:
    week: date
    units_sold: float
    opening_stock_units: float | None
    baseline_order_units: int | None
    in_stock_frac: float | None


@dataclass(frozen=True, slots=True)
class AuditSku:
    sku_id: str
    rows: tuple[WeeklySales, ...]
    lead_time_days: int
    currency: str
    unit_cost: float | None
    moq: int = 1
    shelf_life_days: int | None = None
    lead_time_std_days: float | None = None
    stockout_cost_per_unit: float | None = None

    @property
    def lead_weeks(self) -> int:
        return math.ceil(self.lead_time_days / DAYS_PER_WEEK)


@dataclass(frozen=True, slots=True)
class AuditInput:
    skus: tuple[AuditSku, ...]
    origins: tuple[date, ...]
    horizon_weeks: int


def _number(
    row: dict[str, str],
    name: str,
    line: int,
    *,
    lower: float = 0,
    upper: float = MAX_NUMBER,
    required: bool = False,
) -> float | None:
    value = row.get(name, "").strip()
    if not value:
        if required:
            raise AuditInputError(f"Row {line}: {name} is required")
        return None
    try:
        number = float(value)
    except ValueError:
        number = float("nan")
    if not math.isfinite(number) or not lower <= number <= upper:
        raise AuditInputError(
            f"Row {line}: {name} must be a number between {lower:g} and {upper:g}"
        )
    return number


def _whole(
    row: dict[str, str], name: str, line: int, *, lower: float = 0, upper: float = MAX_NUMBER
) -> int | None:
    number = _number(row, name, line, lower=lower, upper=upper)
    if number is None:
        return None
    if not number.is_integer():
        raise AuditInputError(f"Row {line}: {name} must be a whole number")
    return int(number)


def _weekday(value: str, line: int, current_week: date) -> date:
    try:
        week = date.fromisoformat(value)
    except ValueError as exc:
        raise AuditInputError(f"Row {line}: week must be a Monday in YYYY-MM-DD format") from exc
    if value != week.isoformat() or week.weekday() != 0:
        raise AuditInputError(f"Row {line}: week must be a Monday in YYYY-MM-DD format")
    if week >= current_week:
        raise AuditInputError(f"Row {line}: week must be fully complete")
    return week


def _sku_fields(row: dict[str, str], line: int) -> dict[str, Any]:
    currency = row["currency"].strip().upper()
    if currency and not re.fullmatch(r"[A-Z]{3}", currency):
        raise AuditInputError(f"Row {line}: currency must be a three-letter code")
    max_lead_days = MAX_HORIZON_WEEKS * DAYS_PER_WEEK
    return {
        "currency": currency or None,
        "lead_time_days": _whole(row, "lead_time_days", line, lower=1, upper=max_lead_days),
        "unit_cost": _number(row, "unit_cost", line),
        "moq": _whole(row, "moq", line, lower=1),
        "shelf_life_days": _whole(row, "shelf_life_days", line, lower=1),
        "lead_time_std_days": _number(row, "lead_time_std_days", line, upper=max_lead_days),
        "stockout_cost_per_unit": _number(row, "stockout_cost_per_unit", line),
    }


def parse_csv(content: bytes) -> AuditInput:
    if len(content) > MAX_UPLOAD_BYTES:
        raise AuditInputError("Upload a CSV no larger than 2 MiB")
    try:
        csv_text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AuditInputError("Upload a UTF-8 CSV file") from exc

    reader = csv.DictReader(io.StringIO(csv_text, newline=""), strict=True)
    observations: dict[str, dict[date, WeeklySales]] = defaultdict(dict)
    metadata: dict[str, dict[str, Any]] = defaultdict(dict)
    current_week = current_week_start()
    try:
        columns = [name.strip().lower() for name in (reader.fieldnames or [])]
        if "" in columns or len(set(columns)) != len(columns):
            raise AuditInputError("CSV headers must be present and unique")
        if missing := REQUIRED_COLUMNS - set(columns):
            raise AuditInputError(f"Missing CSV headers: {', '.join(sorted(missing))}")
        reader.fieldnames = columns
        for index, row in enumerate(reader, start=1):
            line = reader.line_num
            if index > MAX_SKUS * MAX_WEEKS:
                raise AuditInputError("Upload at most 10,400 weekly rows")
            if None in row or any(value is None for value in row.values()):
                raise AuditInputError(f"Row {line}: column count must match the header")
            sku_id = row["sku_id"].strip()
            if not sku_id or len(sku_id) > 128:
                raise AuditInputError(f"Row {line}: sku_id must contain 1 to 128 characters")
            if sku_id not in observations and len(observations) >= MAX_SKUS:
                raise AuditInputError("Upload at most 100 SKUs")
            week = _weekday(row["week"].strip(), line, current_week)
            if week in observations[sku_id]:
                raise AuditInputError(f"Row {line}: Duplicate SKU-week")
            units = _number(row, "units_sold", line, required=True)
            assert units is not None
            observations[sku_id][week] = WeeklySales(
                week=week,
                units_sold=units,
                opening_stock_units=_number(row, "opening_stock_units", line),
                baseline_order_units=_whole(row, "baseline_order_units", line),
                in_stock_frac=_number(row, "in_stock_frac", line, upper=1),
            )
            for field_name, value in _sku_fields(row, line).items():
                if value is not None:
                    first = metadata[sku_id].setdefault(field_name, value)
                    if value != first:
                        raise AuditInputError(
                            f"Row {line}: {field_name} must be consistent for each SKU"
                        )
    except csv.Error as exc:
        raise AuditInputError(f"Row {reader.line_num}: CSV structure is invalid") from exc

    if not observations:
        raise AuditInputError("The CSV contains no SKU sales rows")
    skus = []
    origins = None
    for sku_id, by_week in sorted(observations.items()):
        dates = sorted(by_week)
        if (
            not MIN_WEEKS <= len(dates) <= MAX_WEEKS
            or dates[-1] - dates[0] != (len(dates) - 1) * WEEK
        ):
            raise AuditInputError("Each SKU needs 52 to 104 consecutive complete Monday weeks")
        audit_dates = tuple(dates[-AUDIT_WEEKS:])
        if origins is None:
            origins = audit_dates
        elif audit_dates != origins:
            raise AuditInputError("All SKUs must cover the same final eight weeks")
        rows = tuple(by_week[week] for week in dates)
        if rows[-AUDIT_WEEKS].opening_stock_units is None:
            raise AuditInputError(
                f"Enter opening_stock_units for each SKU on {origins[0].isoformat()}"
            )
        if any(row.baseline_order_units is None for row in rows[-AUDIT_WEEKS:]):
            raise AuditInputError(
                "Enter baseline_order_units each evaluation week, including zero when no order was placed"
            )
        values = metadata[sku_id]
        if "lead_time_days" not in values or "currency" not in values:
            raise AuditInputError("Every SKU needs lead_time_days and currency")
        skus.append(
            AuditSku(sku_id=sku_id, rows=rows, unit_cost=values.pop("unit_cost", None), **values)
        )

    assert origins is not None
    days = max(
        sku.lead_time_days + max(POLICY.review_period_days, sku.shelf_life_days or 0)
        for sku in skus
    )
    horizon = min(MAX_HORIZON_WEEKS, math.ceil(days / DAYS_PER_WEEK))
    return AuditInput(tuple(skus), origins, horizon)


def forecast_payload(audit: AuditInput, tenant_id: str) -> dict[str, Any]:
    return {
        "tenant_id": tenant_id,
        "origins": [origin.isoformat() for origin in audit.origins],
        "horizon_weeks": audit.horizon_weeks,
        "history": [
            {
                "sku_id": sku.sku_id,
                "week": row.week.isoformat(),
                "units_sold": row.units_sold,
                "in_stock_frac": row.in_stock_frac,
            }
            for sku in audit.skus
            for row in sku.rows
            if row.week < audit.origins[-1]
        ],
    }


class _Prediction(BaseModel):
    origin: date
    sku_id: str = Field(min_length=1, max_length=128)
    forecast_date: date
    p10: float = Field(ge=0, le=MAX_NUMBER * 100, allow_inf_nan=False)
    p50: float = Field(ge=0, le=MAX_NUMBER * 100, allow_inf_nan=False)
    p90: float = Field(ge=0, le=MAX_NUMBER * 100, allow_inf_nan=False)


class _ForecastResponse(BaseModel):
    model: str = Field(min_length=1, max_length=64)
    forecasts: list[_Prediction] = Field(max_length=MAX_SKUS * AUDIT_WEEKS * MAX_HORIZON_WEEKS)


def _bands(
    audit: AuditInput, response: Any
) -> tuple[str, dict[tuple[str, date], decision_engine.DemandBand]]:
    try:
        forecast = _ForecastResponse.model_validate(response)
    except ValidationError as exc:
        raise AuditForecastError("Forecast service returned an invalid audit response") from exc

    grouped: dict[tuple[str, date], dict[date, _Prediction]] = defaultdict(dict)
    for row in forecast.forecasts:
        key = row.sku_id, row.origin
        if row.forecast_date in grouped[key] or not row.p10 <= row.p50 <= row.p90:
            raise AuditForecastError("Forecast service returned duplicate or unordered predictions")
        grouped[key][row.forecast_date] = row

    bands = {}
    for sku in audit.skus:
        for origin in audit.origins:
            weeks = [origin + step * WEEK for step in range(audit.horizon_weeks)]
            predictions = grouped.pop((sku.sku_id, origin), {})
            if predictions.keys() != set(weeks):
                raise AuditForecastError("Forecast service returned an incomplete set of SKU-weeks")
            ordered = [predictions[week] for week in weeks]
            bands[sku.sku_id, origin] = decision_engine.DemandBand(
                [p.p10 for p in ordered],
                [p.p50 for p in ordered],
                [p.p90 for p in ordered],
            )
    if grouped:
        raise AuditForecastError("Forecast service returned unexpected SKU-weeks")
    return forecast.model, bands


@dataclass(slots=True)
class _Replay:
    on_hand: float
    arrivals: dict[date, int] = field(default_factory=dict)
    unmet_units: float = 0
    stockout_weeks: int = 0
    ending_units_total: float = 0

    def receive(self, week: date) -> None:
        self.on_hand += self.arrivals.pop(week, 0)

    def place(self, week: date, units: int) -> None:
        if units > 0:
            self.arrivals[week] = self.arrivals.get(week, 0) + units

    def sell(self, demand: float) -> None:
        remaining = self.on_hand - demand
        precision = 4 * math.ulp(max(self.on_hand, demand))
        if abs(remaining) <= precision:
            remaining = 0.0
        unmet = max(0.0, -remaining)
        self.on_hand = max(0.0, remaining)
        self.unmet_units += unmet
        self.stockout_weeks += int(unmet > 0)
        self.ending_units_total += self.on_hand


def _replay_sku(
    sku: AuditSku, bands: dict[tuple[str, date], decision_engine.DemandBand], warnings: Counter[str]
) -> tuple[_Replay, _Replay]:
    actual = sku.rows[-AUDIT_WEEKS:]
    opening = actual[0].opening_stock_units
    assert opening is not None
    baseline, sanket = _Replay(opening), _Replay(opening)
    for row in actual:
        week = row.week
        baseline.receive(week)
        sanket.receive(week)
        due_week = week + sku.lead_weeks * WEEK
        assert row.baseline_order_units is not None
        baseline.place(due_week, row.baseline_order_units)
        economics = decision_engine.SkuEconomics(
            sku_id=sku.sku_id,
            sku_code=sku.sku_id,
            on_hand_units=sanket.on_hand,
            inbound_units=sum(sanket.arrivals.values()),
            lead_time_days=sku.lead_time_days,
            moq=sku.moq,
            unit_cost=sku.unit_cost or 0.0,
            cost_known=sku.unit_cost is not None,
            currency=sku.currency,
            lead_time_std_days=sku.lead_time_std_days,
            shelf_life_days=sku.shelf_life_days,
            stockout_cost_per_unit=sku.stockout_cost_per_unit,
        )
        plan = decision_engine.plan_inventory(
            sku=economics, band=bands[sku.sku_id, week], policy=POLICY
        )
        warnings.update({reason.code for reason in plan.warnings})
        sanket.place(due_week, plan.suggested_po_units)
        baseline.sell(row.units_sold)
        sanket.sell(row.units_sold)
    return baseline, sanket


class _UnitSummary(TypedDict):
    unmet_units: float
    stockout_weeks: int
    fill_rate_pct: float | None


def _unit_summary(replays: list[_Replay], demand: float) -> _UnitSummary:
    unmet = math.fsum(replay.unmet_units for replay in replays)
    return {
        "unmet_units": unmet,
        "stockout_weeks": sum(replay.stockout_weeks for replay in replays),
        "fill_rate_pct": round(100 * (1 - unmet / demand), 2) if demand else None,
    }


def _priced_total(pairs: Iterable[tuple[float, float | None]]) -> float | None:
    """Sum of units times price, or None as soon as one price is unknown."""
    amounts = []
    for units, price in pairs:
        if price is None:
            return None
        amounts.append(units * price)
    return math.fsum(amounts)


def _currency_summary(currency: str, replays: list[tuple[AuditSku, _Replay, _Replay]]) -> dict:
    missing_units = sum(sku.unit_cost is None for sku, _, _ in replays)
    missing_stockout = sum(sku.stockout_cost_per_unit is None for sku, _, _ in replays)
    amounts: list[dict[str, float | None]] = []
    for side in (
        [(sku, replay) for sku, replay, _ in replays],
        [(sku, replay) for sku, _, replay in replays],
    ):
        inventory_value_weeks = _priced_total(
            (replay.ending_units_total, sku.unit_cost) for sku, replay in side
        )
        stockout_cost = _priced_total(
            (replay.unmet_units, sku.stockout_cost_per_unit) for sku, replay in side
        )
        amounts.append(
            {
                "average_inventory_value": None
                if inventory_value_weeks is None
                else inventory_value_weeks / AUDIT_WEEKS,
                "holding_cost": None
                if inventory_value_weeks is None
                else inventory_value_weeks * POLICY.holding_cost_pct * DAYS_PER_WEEK / 365,
                "stockout_cost": stockout_cost,
            }
        )
    baseline, sanket = amounts
    savings: dict[str, float | None] = {}
    for label, key in (
        ("working_capital_released", "average_inventory_value"),
        ("holding_cost_saved", "holding_cost"),
        ("stockout_cost_saved", "stockout_cost"),
    ):
        # Both sides price the same SKUs, so an amount is unknown on both or on neither.
        before, after = baseline[key], sanket[key]
        savings[label] = None if before is None or after is None else before - after
    for metrics in (baseline, sanket, savings):
        for key, amount in metrics.items():
            if amount is not None:
                metrics[key] = round(amount, 2)
    return {
        "currency": currency,
        "sku_count": len(replays),
        "missing_unit_cost_skus": missing_units,
        "missing_stockout_cost_skus": missing_stockout,
        "baseline": baseline,
        "sanket": sanket,
        "savings": savings,
    }


_PLANNING_WARNINGS = {
    "missing_lead_time_variability": "Supplier lead-time variability is missing",
    "shelf_life_moq_conflict": "The minimum order exceeded expected sell-through before expiry",
    "shelf_life_horizon": "The forecast horizon was too short to assess shelf life",
    "forecast_horizon_extended": "The order plan extended its forecast estimate beyond the supplied horizon",
    "shelf_life_limit": "Shelf life reduced the suggested order",
    "shelf_life_no_room": "Existing stock filled expected sell-through before expiry",
}


def run_audit(audit: AuditInput, predictions: Any) -> dict[str, Any]:
    model, bands = _bands(audit, predictions)
    warnings: Counter[str] = Counter()
    by_currency = defaultdict(list)
    baselines, candidates = [], []
    for sku in audit.skus:
        baseline, sanket = _replay_sku(sku, bands, warnings)
        by_currency[sku.currency].append((sku, baseline, sanket))
        baselines.append(baseline)
        candidates.append(sanket)

    tested = [row for sku in audit.skus for row in sku.rows[-AUDIT_WEEKS:]]
    demand = math.fsum(row.units_sold for row in tested)
    base = _unit_summary(baselines, demand)
    candidate = _unit_summary(candidates, demand)
    avoided = base["unmet_units"] - candidate["unmet_units"]
    notes = []
    for code, count in sorted(warnings.items()):
        if label := _PLANNING_WARNINGS.get(code):
            notes.append({"code": code, "message": f"{label} in {count} SKU-weeks."})
    limited = sum(row.in_stock_frac is not None and row.in_stock_frac < 1 for row in tested)
    if limited:
        notes.append(
            {
                "code": "recorded_stockouts",
                "message": f"Recorded sales may understate demand in {limited} SKU-weeks with limited availability.",
            }
        )
    unrecorded = sum(row.in_stock_frac is None for row in tested)
    if unrecorded:
        notes.append(
            {
                "code": "availability_missing",
                "message": f"Availability is missing for {unrecorded} SKU-weeks.",
            }
        )

    return {
        "provenance": "simulated",
        "forecast_model": model,
        "first_week": audit.origins[0].isoformat(),
        "last_week": audit.origins[-1].isoformat(),
        "sku_count": len(audit.skus),
        "weeks": AUDIT_WEEKS,
        "assumptions": {
            "demand_source": "recorded_sales",
            "baseline_source": "uploaded_orders",
            "opening_pipeline": "empty_for_both",
            "holding_cost_rate": POLICY.holding_cost_pct,
            "lead_time_rounding": "ceil_days_to_weeks",
            "review_period_days": POLICY.review_period_days,
        },
        "baseline": base,
        "sanket": candidate,
        "savings": {
            "unmet_units_avoided": avoided,
            "stockout_weeks_avoided": base["stockout_weeks"] - candidate["stockout_weeks"],
            "fill_rate_delta_pct": round(100 * avoided / demand, 2) if demand else None,
        },
        "currencies": [
            _currency_summary(currency, replays)
            for currency, replays in sorted(by_currency.items())
        ],
        "warnings": notes,
    }
