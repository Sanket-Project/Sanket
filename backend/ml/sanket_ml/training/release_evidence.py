"""Operator-safe evidence for calibrated model release jobs."""
from __future__ import annotations

from datetime import date, timedelta
from math import isfinite
from numbers import Real

from sanket_ml.models.foundation.timestral import TIMESTRAL_CHECKPOINTS
from sanket_ml.training.tenant_hybrid import NOMINAL_COVERAGE, promotion_requirements
from sanket_ml.training.tenant_pipeline import NATIVE, TenantHybrid

_PHASES = ("fit", "calibration", "evaluation")
_METRICS = ("rows", "coverage", "pinball", "inventory_cost", "holding_cost", "stockout_cost", "inventory_windows")
_COST_FIELDS = ("holding_per_unit_week", "stockout_per_unit", "lead_time_weeks", "opening_stock")


def _number(value):
    return float(value) if isinstance(value, Real) and not isinstance(value, bool) and isfinite(value) else None


def _origins(metrics: dict, horizon: int, trained_through: date) -> tuple[dict, bool]:
    origins = metrics.get("origins", {})
    zero = {phase: [] for phase in _PHASES}
    try:
        split = {phase: [date.fromisoformat(value) for value in origins[phase]] for phase in _PHASES}
    except (KeyError, TypeError, ValueError):
        return zero, False
    dates = [value for values in split.values() for value in values]
    valid = (
        all(split.values()) and len(dates) <= 9 and all(value.weekday() == 0 for value in dates)
        and all(after >= before + timedelta(weeks=horizon) for before, after in zip(dates, dates[1:]))
        and dates[-1] + timedelta(weeks=horizon - 1) <= trained_through
        and (metrics.get("evaluation_origin_count") or 0) <= len(split["evaluation"])
    )
    return ({phase: [value.isoformat() for value in values] for phase, values in split.items()}, True) if valid else (zero, False)


def checkpoint_revisions(artifact: TenantHybrid) -> dict[str, str]:
    return {NATIVE: artifact.chronos_revision, **{
        name: TIMESTRAL_CHECKPOINTS[name][1] for name in artifact.models if name in TIMESTRAL_CHECKPOINTS
    }}


def release_evidence(artifact: TenantHybrid) -> dict:
    metrics = artifact.fit.metrics
    windows, disjoint = _origins(metrics, artifact.horizon, artifact.trained_through)
    gate = promotion_requirements(metrics)
    gate.insert(0, {"requirement": "Chronological windows", "passed": disjoint,
                    "detail": "Require chronological, non-overlapping fit, calibration and holdout windows."})
    scenario = metrics.get("cost_assumptions", {})
    return {
        "status": "held_out_empirical" if metrics.get("calibration_status") == "held_out_empirical" else "insufficient_data",
        "promotable": artifact.fit.promotable and all(check["passed"] for check in gate),
        "horizon_weeks": artifact.horizon,
        "nominal_coverage": NOMINAL_COVERAGE,
        "checkpoints": checkpoint_revisions(artifact),
        "windows": windows,
        "cohort_size": _number(metrics.get("evaluation_sku_count")),
        "baseline": {key: _number(metrics.get("adjusted_base", {}).get(key)) for key in _METRICS},
        "calibrated": {key: _number(metrics.get("adjusted_hybrid", {}).get(key)) for key in _METRICS},
        "gate": gate,
        "cost_assumptions": {"currency": None, "unit": "scenario units", **{
            key: _number(scenario.get(key)) for key in _COST_FIELDS
        }},
    }


def insufficient_history_evidence(horizon: int) -> dict:
    return {
        "status": "insufficient_data", "promotable": False, "horizon_weeks": horizon,
        "nominal_coverage": NOMINAL_COVERAGE,
        "gate": [{"requirement": "Chronological windows", "passed": False,
                  "detail": "Sales history does not support separate fit, calibration and holdout windows."}],
    }
