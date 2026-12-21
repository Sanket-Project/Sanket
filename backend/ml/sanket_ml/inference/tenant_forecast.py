"""Apply an eligible tenant hybrid to the latest RLS-scoped sales history."""
from __future__ import annotations

from datetime import date
from uuid import UUID

import pandas as pd

from sanket_ml.config import MLSettings
from sanket_ml.data.loader import HistoricalSalesLoader
from sanket_ml.inference.tenant_artifact import load_tenant_hybrid
from sanket_ml.inference.zero_shot import ZeroShotResult
from sanket_ml.models.base import ForecastQuantiles
from sanket_ml.training.tenant_hybrid import QUANTILES, WEEK
from sanket_ml.training.tenant_pipeline import forecast_candidates, foundation_predictor

DRIVER_LABELS = {
    "p10": "the foundation model's low estimate", "p50": "the foundation model's midpoint",
    "p90": "the foundation model's high estimate", "h": "the number of weeks ahead",
    "season_sin": "the time of year", "season_cos": "the time of year",
    "discount_depth": "the planned discount", "planned_price": "the planned price",
    "store_tier": "the store tier", "lead_time_days": "the recorded supplier lead time",
    "diwali": "the published Diwali calendar", "pongal": "the published Pongal calendar",
    "eid": "the published Eid calendar", "wedding": "the published wedding-season calendar",
}


def _explanations(adjusted: pd.DataFrame) -> dict:
    groups = adjusted.loc[adjusted["median_adjustment_units"].notna()].groupby("unique_id")
    summary = {}
    for uid, rows in groups:
        difference = float(rows["median_adjustment_units"].mean())
        if abs(difference) < .05:
            continue
        flags = rows["driver"].dropna().loc[lambda column: column.ne("")]
        driver = DRIVER_LABELS.get(flags.value_counts().index[0]) if not flags.empty else None
        direction = "raises" if difference > 0 else "lowers"
        explanation = f"The tenant model {direction} expected demand by {abs(difference):.1f} units a week on average."
        if driver:
            explanation += f" The strongest input to the adjustment was {driver}."
        summary[uid] = explanation
        if len(summary) == 500:
            break
    return summary


def tenant_hybrid_forecast(settings: MLSettings, tenant: UUID, industry: str,
                           origin: date, horizon: int, *, version: str) -> ZeroShotResult | None:
    artifact = load_tenant_hybrid(settings, tenant, industry, origin, horizon, version=version)
    if artifact is None:
        return None
    panel = HistoricalSalesLoader(settings).load(tenant, industry, end=origin, min_observations=1)
    if panel.data.empty or panel.last_week != pd.Timestamp(origin) - WEEK:
        return None
    base = forecast_candidates(panel.data, pd.Timestamp(origin), horizon, settings, foundation_predictor(settings),
                               allowed_skus=panel.active_sku_ids, models=artifact.models, routes=artifact.routes,
                               plans=artifact.plans, events=artifact.events)
    if base.attrs.get("candidate_failures"):
        return None
    sample = artifact.fit.apply(base, explain=True)
    if "median_adjustment_units" not in sample or not sample["median_adjustment_units"].notna().any():
        return None
    sample["median_adjustment_units"] = (sample["p50"] - base["p50"]).where(sample["median_adjustment_units"].notna())
    forecasts = ForecastQuantiles(
        sample["unique_id"].tolist(), sample["ds"].tolist(),
        *(sample[col].to_numpy() for col, _ in QUANTILES), model_name="tenant_hybrid",
    )
    forecasts.validate()
    forecast_ids = set(forecasts.unique_id)
    calibrated_ids = sorted(sample.loc[sample["median_adjustment_units"].notna(), "unique_id"].unique())
    omitted = [
        {"sku_id": uid, "reason": "insufficient_contiguous_history_or_category_prior",
         "observations": int(panel.observation_counts.get(uid, 0))}
        for uid in panel.active_sku_ids if uid not in forecast_ids
    ]
    return ZeroShotResult(
        forecast=forecasts, source_model="trained", context_source="artifact", n_series=len(forecast_ids),
        used_observations=len(panel.data), history_end=origin, first_forecast_week=origin, omitted=omitted,
        lineage={
            "artifact_version": version,
            "method": "tenant_residual_cqr_v1", "interval_nominal_level": .8,
            "interval_validation": "held_out_empirical", "validation": artifact.fit.metrics,
            "calibrated_skus": len(calibrated_ids), "native_skus": len(forecast_ids) - len(calibrated_ids),
            "calibrated_sku_ids": calibrated_ids[:500],
            "checkpoint_revision": artifact.chronos_revision,
            "foundation_skus": {name: int(rows["unique_id"].nunique()) for name, rows in sample.groupby("model")},
            "category_prior_skus": int(sample.loc[sample["category_prior"], "unique_id"].nunique()),
            "candidate_failures": base.attrs.get("candidate_failures", {}),
            "sku_explanations": _explanations(sample),
        },
    )
