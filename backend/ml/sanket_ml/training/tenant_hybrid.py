"""Chronological residual fitting, conformal offsets, and promotion evidence."""
from __future__ import annotations

import math
from dataclasses import dataclass
from numbers import Real

import numpy as np
import pandas as pd

from sanket_ml.optimization.inventory_replay import InventoryScenario, score_inventory

QUANTILES = (("p10", .1), ("p50", .5), ("p90", .9))
FESTIVALS = ("diwali", "pongal", "eid", "wedding")
PLAN_FIELDS = ("discount_depth", "planned_price", "store_tier", "lead_time_days", "category", "region")
FEATURES = ("p10", "p50", "p90", "h", "season_sin", "season_cos", *PLAN_FIELDS[:4], *FESTIVALS)
WEEK = pd.Timedelta(weeks=1)
DEFAULT_SCENARIO = InventoryScenario(holding_cost=1, stockout_cost=9)
NOMINAL_COVERAGE = .8
PROMOTION_MIN_POINTS = 30


class InsufficientTrainingHistoryError(ValueError):
    """The workspace cannot supply separate chronological evaluation windows."""


def _dates(values: pd.Series) -> pd.Series:
    return pd.to_datetime(values, utc=True).dt.tz_localize(None)


def point_in_time_features(grid: pd.DataFrame, origin: pd.Timestamp, plans: pd.DataFrame | None,
                           events: pd.DataFrame | None) -> pd.DataFrame:
    """Join only the latest plan that was published for the target by this origin."""
    rows = grid.copy()
    for field in PLAN_FIELDS:
        rows[field] = np.nan if field in PLAN_FIELDS[:4] else ""
    keys = ["unique_id", "ds"]
    if plans is not None and not plans.empty:
        available = plans.assign(ds=_dates(plans["ds"]), known_at=_dates(plans["known_at"]))
        available = available[available["known_at"] <= origin].sort_values("known_at", kind="stable")
        fields = [field for field in PLAN_FIELDS if field in available]
        latest = available.drop_duplicates(keys, keep="last")
        rows = rows.drop(columns=fields).merge(latest[keys + fields], on=keys, how="left", validate="many_to_one")

    rows["region"] = rows["region"].fillna("").astype(str).str.upper().str.strip()
    rows["category"] = rows["category"].fillna("").astype(str)
    for field in PLAN_FIELDS[:4]:
        rows[field] = pd.to_numeric(rows[field], errors="coerce")
    week = rows["ds"].dt.isocalendar().week.to_numpy(dtype=float)
    rows["season_sin"] = np.sin(2 * np.pi * week / 52)
    rows["season_cos"] = np.cos(2 * np.pi * week / 52)

    for event in FESTIVALS:
        rows[event] = np.nan
    if events is None or events.empty:
        return rows
    known = events.loc[_dates(events["known_at"]) <= origin].copy()
    if known.empty:
        return rows
    dates = _dates(known["date"]).dt.normalize()
    known["ds"] = dates - pd.to_timedelta(dates.dt.dayofweek, unit="D")
    known["region"] = known["region"].astype(str).str.upper().str.strip()
    codes = known["event"].astype(str).str.lower().str.strip()
    for event in FESTIVALS:
        selected = known[codes == event]
        national = rows["ds"].isin(selected.loc[selected["region"].isin(["IN", "ALL"]), "ds"])
        regional = pd.MultiIndex.from_frame(rows[["ds", "region"]]).isin(
            pd.MultiIndex.from_frame(selected[["ds", "region"]]),
        ) & rows["region"].ne("")
        rows[event] = np.where(national | regional, 1.0, np.where(rows["region"].ne(""), 0.0, np.nan))
    return rows


def split_origins(weeks, horizon: int, min_history: int) -> tuple[list, list, list]:
    """Choose complete, non-overlapping windows ending at the latest observed week."""
    dates = pd.DatetimeIndex(weeks).unique().sort_values()
    if horizon < 1 or min_history < 1 or len(dates) < min_history + 3 * horizon:
        raise InsufficientTrainingHistoryError("History cannot support disjoint fit, calibration, and evaluation windows")
    if (dates.dayofweek != 0).any() or (dates[1:] - dates[:-1] != WEEK).any():
        raise ValueError("Training needs a continuous Monday calendar")
    windows = list(dates[len(dates) - horizon:min_history - 1:-horizon][::-1])
    tail_size = 2 if len(windows) >= 5 else 1
    return windows[:-2 * tail_size][-5:], windows[-2 * tail_size:-tail_size], windows[-tail_size:]


def _features(rows: pd.DataFrame) -> pd.DataFrame:
    return rows.reindex(columns=list(FEATURES)).astype(float).replace([np.inf, -np.inf], np.nan)


def _known_targets(rows: pd.DataFrame) -> pd.Series:
    return rows["observed"].eq(1) & np.isfinite(rows["y"])


def _adjustable(rows: pd.DataFrame) -> pd.Series:
    return rows["tier"].isin(["A", "B"]) & rows.get("adjustment_eligible", True)


def _conformal_offset(scores: np.ndarray, coverage: float = NOMINAL_COVERAGE) -> float:
    rank = min(len(scores), math.ceil((len(scores) + 1) * coverage))
    return float(np.partition(scores, rank - 1)[rank - 1])


def evaluate_forecasts(rows: pd.DataFrame, scenario: InventoryScenario, horizon: int) -> dict:
    sampled = rows[_known_targets(rows)]
    y = sampled["y"].to_numpy(dtype=float)
    pinball = []
    for column, level in QUANTILES:
        error = y - sampled[column].to_numpy(dtype=float)
        pinball.append(float(np.maximum(level * error, (level - 1) * error).mean()) if len(y) else None)
    replay = score_inventory(rows, scenario, horizon) if horizon > scenario.lead_time_weeks else {}
    return {
        "rows": len(y), "coverage": float(((y >= sampled["p10"]) & (y <= sampled["p90"])).mean()) if len(y) else None,
        "at_or_below_p90": float((y <= sampled["p90"]).mean()) if len(y) else None,
        "width_units": float((sampled["p90"] - sampled["p10"]).mean()) if len(y) else None,
        "pinball": float(np.mean(pinball)) if len(y) else None,
        "pinball_by_quantile": dict(zip((col for col, _ in QUANTILES), pinball, strict=True)),
        "inventory_cost": replay.get("cost_per_sku_week"), "inventory_windows": replay.get("sku_origin_windows", 0),
        "holding_cost": replay.get("holding_cost"), "stockout_cost": replay.get("stockout_cost"),
    }


def promotion_requirements(metrics: dict, min_points: int = PROMOTION_MIN_POINTS) -> list[dict]:
    """Evaluate the gate from matched, observed holdout measures."""
    baseline = metrics.get("adjusted_base", {})
    calibrated = metrics.get("adjusted_hybrid", {})
    native_coverage, adjusted_coverage = baseline.get("coverage"), calibrated.get("coverage")
    native_pinball, adjusted_pinball = baseline.get("pinball"), calibrated.get("pinball")
    native_cost, adjusted_cost = baseline.get("inventory_cost"), calibrated.get("inventory_cost")

    def valid(value, upper=math.inf):
        return isinstance(value, Real) and not isinstance(value, bool) and math.isfinite(value) and 0 <= value <= upper

    def enough(value, minimum):
        return valid(value) and value >= minimum

    coverage_available = valid(native_coverage, 1) and valid(adjusted_coverage, 1)
    checks = [
        ("Fit and calibration observations", metrics.get("calibration_status") == "held_out_empirical"
         and enough(metrics.get("fit_rows"), min_points) and enough(metrics.get("calibration_rows"), min_points),
         f"Require {min_points} observed rows in each independent window."),
        ("Evaluation origins", enough(metrics.get("evaluation_origin_count"), 2),
         "Require at least two holdout origins with observed targets."),
        ("Matched holdout observations", enough(calibrated.get("rows"), min_points)
         and calibrated.get("rows") == baseline.get("rows"), f"Require {min_points} or more matched observations."),
        ("Minimum coverage", valid(adjusted_coverage, 1) and adjusted_coverage >= .75,
         "Require at least 75% measured coverage for the nominal 80% interval."),
        ("Coverage error", coverage_available and abs(adjusted_coverage - NOMINAL_COVERAGE)
         <= abs(native_coverage - NOMINAL_COVERAGE) + .02,
         "Coverage error may rise by at most 2 percentage points versus native forecasts."),
        ("Pinball loss", valid(native_pinball) and valid(adjusted_pinball) and adjusted_pinball <= native_pinball,
         "Calibrated pinball loss must be at or below native pinball loss."),
        ("Inventory cost", enough(calibrated.get("inventory_windows"), 1)
         and calibrated.get("inventory_windows") == baseline.get("inventory_windows")
         and valid(native_cost) and valid(adjusted_cost) and adjusted_cost <= native_cost,
         "Require complete matched replays and cost at or below the native forecasts."),
    ]
    return [{"requirement": name, "passed": bool(passed), "detail": detail} for name, passed, detail in checks]


@dataclass(slots=True)
class HybridFit:
    models: dict
    offsets: dict[int, float]
    metrics: dict
    promotable: bool = False

    def apply(self, rows: pd.DataFrame, *, explain: bool = False) -> pd.DataFrame:
        adjusted = rows.copy()
        selected = _adjustable(adjusted) & adjusted["h"].isin(self.offsets)
        if not selected.any() or not self.models:
            return adjusted
        x = _features(adjusted.loc[selected])
        if explain:
            contributions = self.models["p50"].booster_.predict(x, pred_contrib=True)[:, :-1]
            observed = np.isfinite(x.to_numpy())
            magnitudes = np.where(observed, np.abs(contributions), 0)
            columns = np.asarray(FEATURES)[magnitudes.argmax(axis=1)]
            adjusted.loc[selected, "driver"] = np.where(magnitudes.max(axis=1) > 0, columns, "")
            adjusted.loc[selected, "median_adjustment_units"] = self.models["p50"].predict(x)
        for column, _ in QUANTILES:
            adjusted[column] = adjusted[column].astype(float)
            adjusted.loc[selected, column] += self.models[column].predict(x)
        offset = adjusted.loc[selected, "h"].map(self.offsets)
        median = adjusted.loc[selected, "p50"].clip(lower=0)
        adjusted.loc[selected, "p10"] = np.minimum(median, (adjusted.loc[selected, "p10"] - offset).clip(lower=0))
        adjusted.loc[selected, "p50"] = median
        adjusted.loc[selected, "p90"] = np.maximum(median, adjusted.loc[selected, "p90"] + offset)
        return adjusted


def fit_hybrid(train: pd.DataFrame, calibration: pd.DataFrame, validation: pd.DataFrame, *, horizon: int,
               min_points: int = PROMOTION_MIN_POINTS, seed: int = 42, scenario: InventoryScenario = DEFAULT_SCENARIO) -> HybridFit:
    """Train on earlier out-of-fold predictions, then calibrate and measure later."""
    phases = (train, calibration, validation)
    if any(rows.empty for rows in phases) or any(
        earlier["ds"].max() >= later["origin"].min() for earlier, later in zip(phases, phases[1:])
    ):
        raise ValueError("Fit, calibration and evaluation windows must be nonempty and disjoint")

    fit = train[_known_targets(train) & _adjustable(train)]
    cal = calibration[_known_targets(calibration) & _adjustable(calibration)]
    model = HybridFit({}, {}, {"fit_rows": len(fit), "calibration_rows": len(cal),
                              "calibration_status": "insufficient_data",
                              "cost_assumptions": {"holding_per_unit_week": scenario.holding_cost,
                                                   "stockout_per_unit": scenario.stockout_cost,
                                                   "lead_time_weeks": scenario.lead_time_weeks,
                                                   "opening_stock": scenario.opening_stock},
                              "base": evaluate_forecasts(validation, scenario, horizon)})
    if len(fit) < min_points or len(cal) < min_points:
        model.metrics["hybrid"] = model.metrics["base"]
        return model

    from lightgbm import LGBMRegressor

    fit_x = _features(fit)
    cal_x = _features(cal)
    cal_y = cal["y"].to_numpy(dtype=float)
    adjusted = {}
    for column, level in QUANTILES:
        regressor = LGBMRegressor(objective="quantile", alpha=level, n_estimators=60, num_leaves=9,
                                  learning_rate=.05, min_child_samples=10, n_jobs=1, verbosity=-1,
                                  random_state=seed)
        regressor.fit(fit_x, fit["y"] - fit[column])
        model.models[column] = regressor
        adjusted[column] = cal[column].to_numpy() + regressor.predict(cal_x)
    median = np.maximum(0, adjusted["p50"])
    low = np.clip(adjusted["p10"], 0, median)
    high = np.maximum(adjusted["p90"], median)
    scores = np.maximum(low - cal_y, cal_y - high)
    pooled = _conformal_offset(scores)
    for step in sorted(cal["h"].unique()):
        selected = scores[cal["h"].eq(step)]
        model.offsets[int(step)] = _conformal_offset(selected) if len(selected) >= min_points else pooled

    result = model.apply(validation)
    model.metrics["hybrid"] = evaluate_forecasts(result, scenario, horizon)
    applied = _adjustable(validation) & validation["h"].isin(model.offsets)
    baseline = evaluate_forecasts(validation.loc[applied], scenario, horizon)
    measured = evaluate_forecasts(result.loc[applied], scenario, horizon)
    observed = result.loc[applied & _known_targets(result)]
    model.metrics.update(calibration_status="held_out_empirical", adjusted_base=baseline, adjusted_hybrid=measured,
                         evaluation_origin_count=observed["origin"].nunique(),
                         evaluation_sku_count=observed["unique_id"].nunique())
    model.promotable = all(requirement["passed"] for requirement in promotion_requirements(model.metrics, min_points))
    return model
