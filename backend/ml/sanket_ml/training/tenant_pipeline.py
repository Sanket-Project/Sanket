"""Tenant model routing, rolling-origin evidence, and live forecast assembly."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from math import ceil

import numpy as np
import pandas as pd
import structlog

from sanket_ml.config import MLSettings
from sanket_ml.data.censoring import reconstruct_training_demand
from sanket_ml.inference.zero_shot import predict_chronos
from sanket_ml.models.foundation.timestral import TIMESTRAL_CHECKPOINTS, predict_timestral
from sanket_ml.optimization.inventory_replay import InventoryScenario
from sanket_ml.training.tenant_hybrid import (
    DEFAULT_SCENARIO,
    FESTIVALS,
    WEEK,
    HybridFit,
    evaluate_forecasts,
    fit_hybrid,
    point_in_time_features,
    split_origins,
)

log = structlog.get_logger(__name__)
DEFAULT_MODELS = ("chronos2", *TIMESTRAL_CHECKPOINTS)
NATIVE = "chronos2"
PREFERRED = {"A": "timestral209", "B": "timestral28", "C": "timestral28", "cold": "timestral28"}
KEYS = ["unique_id", "origin", "ds"]
Predictor = Callable[[str, dict[str, np.ndarray], int, dict[str, np.ndarray] | None], tuple[np.ndarray, ...]]


def foundation_predictor(settings: MLSettings) -> Predictor:
    comparison = settings.model_copy(update={"zero_shot_cross_learning": False})

    def predict(name, contexts, horizon, known):
        if name == NATIVE:
            return predict_chronos(comparison, contexts, horizon)
        return predict_timestral(name, contexts, horizon, settings.zero_shot_batch_size, known)

    return predict


def _tiers(history: pd.DataFrame, origin: pd.Timestamp) -> dict[str, str]:
    trailing = history[history["ds"] >= origin - 13 * WEEK]
    price = pd.to_numeric(trailing.get("sell_price"), errors="coerce") if "sell_price" in trailing else None
    if "revenue" in trailing:
        revenue = pd.to_numeric(trailing["revenue"], errors="coerce")
    elif price is not None:
        revenue = trailing["y"] * price
    else:
        return {}
    # Rank only the SKUs with recorded nonnegative revenue in the lookback.
    revenue = revenue.where(np.isfinite(revenue) & revenue.ge(0))
    rank = (trailing.assign(revenue=revenue).groupby("unique_id")["revenue"].sum(min_count=1)
            .dropna().sort_values(ascending=False, kind="stable"))
    a, b = ceil(len(rank) * .2), ceil(len(rank) * .7)
    return {uid: "A" if i < a else "B" if i < b else "C" for i, uid in enumerate(rank.index)}


def _category_history(uid: str, category: str, categories: dict, by_sku: dict,
                      origin: pd.Timestamp, min_history: int) -> pd.Series | None:
    peers = [group[["ds", "y"]] for peer, group in by_sku.items() if peer != uid and categories.get(peer) == category]
    if not category or len(peers) < 3:
        return None
    cohort = pd.concat(peers).groupby("ds")["y"].agg(["count", "mean"])
    cohort = cohort.loc[cohort["count"] >= 3, "mean"].tail(max(min_history, 8))
    if len(cohort) < min_history or cohort.index[-1] != origin - WEEK:
        return None
    if (cohort.index[1:] - cohort.index[:-1] != WEEK).any():
        return None
    return cohort


def _write_forecast(grid: pd.DataFrame, origin: pd.Timestamp, horizon: int, name: str, contexts: dict,
                    prediction: tuple[np.ndarray, ...]) -> pd.DataFrame:
    low, median, high = (np.asarray(q, dtype=float) for q in prediction)
    shape = (len(contexts), horizon)
    if any(q.shape != shape or not np.isfinite(q).all() for q in (low, median, high)):
        raise ValueError(f"{name} returned invalid quantile arrays")
    median = np.maximum(0, median)
    output = grid.set_index("unique_id").loc[list(contexts)].reset_index()
    output["p10"] = np.clip(low, 0, median).ravel()
    output["p50"] = median.ravel()
    output["p90"] = np.maximum(high, median).ravel()
    return output.assign(origin=origin, model=name)


def forecast_candidates(panel: pd.DataFrame, origin: pd.Timestamp, horizon: int, settings: MLSettings,
                        predict: Predictor, *, plans: pd.DataFrame | None = None, events: pd.DataFrame | None = None,
                        allowed_skus=None, models: tuple[str, ...] = DEFAULT_MODELS,
                        routes: dict | None = None) -> pd.DataFrame:
    """Build an origin's predictions from prior sales and published inputs only."""
    history = panel.loc[panel["ds"] < origin].sort_values(["unique_id", "ds"])
    uids = sorted(set(allowed_skus) if allowed_skus is not None else set(history["unique_id"]))
    if not uids:
        raise ValueError("Forecast origin has no SKU history")
    if len(uids) > settings.zero_shot_max_series:
        raise ValueError("SKU count exceeds the tenant forecast limit")
    grid = pd.MultiIndex.from_product([uids, pd.date_range(origin, periods=horizon, freq="W-MON")],
                                      names=["unique_id", "ds"]).to_frame(index=False)
    grid = point_in_time_features(grid, origin, plans, events)
    grid["h"] = (grid["ds"] - origin).dt.days // 7 + 1
    categories = grid.drop_duplicates("unique_id").set_index("unique_id")["category"].to_dict()
    grid["category"] = grid["unique_id"].map(categories)
    tiers = _tiers(history, origin)
    corrected = reconstruct_training_demand(history, settings)
    by_sku = dict(tuple(corrected.groupby("unique_id", sort=False)))
    contexts, dates, cold = {}, {}, {}
    min_history = max(1, settings.zero_shot_min_observations)
    for uid in uids:
        group = by_sku.get(uid)
        own = group.set_index("ds")["y"] if group is not None else pd.Series(dtype=float)
        age_days = int((origin - own.index[0]).days) if not own.empty else 0
        if age_days < 60:
            tiers[uid] = "cold"
        history_values = own if not own.empty and own.index[-1] == origin - WEEK else own.iloc[0:0]
        if len(history_values) < min_history and tiers.get(uid) == "cold":
            prior = _category_history(uid, categories[uid], categories, by_sku, origin, min_history)
            if prior is not None:
                history_values = own.combine_first(prior).sort_index()
                cold[uid] = True
        if len(history_values) >= min_history:
            history_values = history_values.tail(settings.zero_shot_default_context_weeks)
            if (history_values.index[1:] - history_values.index[:-1] == WEEK).all():
                contexts[uid] = history_values.to_numpy(dtype=np.float32)
                dates[uid] = history_values.index
    if not contexts:
        raise ValueError("Forecast has no SKU with sufficient contiguous history or a category prior")

    grid["tier"] = grid["unique_id"].map(tiers).fillna("unclassified")
    grid["category_prior"] = grid["unique_id"].isin(cold)
    desired = {uid: _routed_model(tiers.get(uid, "unclassified"), categories[uid], routes) for uid in contexts}
    output, failures = [], {}
    for name in models:
        if name == NATIVE:
            selected = {uid: context for uid, context in contexts.items() if routes is None or desired[uid] == NATIVE}
        else:
            selected = {uid: context for uid, context in contexts.items() if PREFERRED.get(tiers.get(uid)) == name
                        and (routes is None or desired[uid] == name)}
        if not selected:
            continue
        try:
            warm = {uid: value for uid, value in selected.items() if tiers.get(uid) != "cold" or name == NATIVE}
            if warm:
                output.append(_write_forecast(grid, origin, horizon, name, warm, predict(name, warm, horizon, None)))
            recently_launched = {uid: value for uid, value in selected.items() if uid not in warm}
            if recently_launched:
                covariates = {
                    uid: point_in_time_features(pd.DataFrame({"unique_id": uid, "ds": dates[uid].append(
                        pd.date_range(origin, periods=horizon, freq="W-MON"),
                    )}), origin, plans, events)[["season_sin", "season_cos", *FESTIVALS]].to_numpy(dtype=np.float32).T
                    for uid in recently_launched
                }
                output.append(_write_forecast(grid, origin, horizon, name, recently_launched,
                                              predict(name, recently_launched, horizon, covariates)))
        except Exception as exc:
            if name == NATIVE:
                raise
            failures[name] = type(exc).__name__
            log.warning("forecast.candidate_unavailable", model=name, error_type=type(exc).__name__)

    if routes is not None:
        covered = {uid for result in output for uid in result["unique_id"]}
        fallback = {uid: context for uid, context in contexts.items() if uid not in covered}
        if fallback:
            output.append(_write_forecast(grid, origin, horizon, NATIVE, fallback,
                                          predict(NATIVE, fallback, horizon, None)))
    if not output:
        raise RuntimeError("No foundation model produced tenant forecasts")
    combined = pd.concat(output, ignore_index=True)
    combined["adjustment_eligible"] = combined["unique_id"].map(desired).eq(combined["model"])
    combined.attrs["candidate_failures"] = failures
    return combined


def _routed_model(tier: str, category: str, routes: dict | None) -> str:
    if tier == "cold":
        return PREFERRED[tier]
    return (routes or {}).get((tier, category), (routes or {}).get((tier, ""), NATIVE))


def select_routes(rows: pd.DataFrame, horizon: int, scenario: InventoryScenario = DEFAULT_SCENARIO) -> dict:
    """Freeze the cost/coverage choice using only paired model-selection origins."""
    result = {}
    for tier, cohort in rows.groupby("tier"):
        if tier not in {"A", "B", "C"}:
            continue
        for category, group in [("", cohort), *cohort.loc[cohort["category"].ne("")].groupby("category")]:
            by_model = dict(tuple(group.groupby("model")))
            if NATIVE not in by_model or PREFERRED[tier] not in by_model:
                continue
            preferred = PREFERRED[tier]
            common = by_model[NATIVE][KEYS].merge(by_model[preferred][KEYS], on=KEYS, validate="one_to_one")
            ranking = []
            for name in (NATIVE, preferred):
                score = evaluate_forecasts(by_model[name].merge(common, on=KEYS, validate="one_to_one"), scenario, horizon)
                if score["inventory_cost"] is not None:
                    coverage_ok = abs(score["coverage"] - .8) <= .12
                    ranking.append((not coverage_ok, score["inventory_cost"], name))
            if len(ranking) == 2:
                result[(tier, category)] = min(ranking)[2]
    return result


def _training_rows(panel, origin, horizon, settings, predict, plans, events, models, routes=None) -> pd.DataFrame:
    predicted = forecast_candidates(panel, origin, horizon, settings, predict, plans=plans, events=events,
                                    models=models, routes=routes)
    matched = panel[["unique_id", "ds", "y", "observed"]].copy()
    if "in_stock_frac" in panel:
        censored = pd.to_numeric(panel["in_stock_frac"], errors="coerce").lt(settings.censoring_availability_threshold)
        matched.loc[censored, "observed"] = 0
    return predicted.merge(matched, on=["unique_id", "ds"], how="inner", validate="many_to_one")


def _apply_routes(frame: pd.DataFrame, routes: dict) -> pd.DataFrame:
    desired = pd.Series((_routed_model(t, c, routes) for t, c in zip(frame["tier"], frame["category"], strict=True)),
                        index=frame.index)
    native_fallback = ~frame["unique_id"].isin(frame.loc[frame["model"].eq(desired), "unique_id"])
    selected = frame["model"].eq(desired)
    return frame.loc[selected | (native_fallback & frame["model"].eq(NATIVE))].assign(adjustment_eligible=selected)


@dataclass(slots=True)
class TenantHybrid:
    fit: HybridFit
    routes: dict
    horizon: int
    trained_through: date
    plans: pd.DataFrame | None
    events: pd.DataFrame | None
    models: tuple[str, ...]
    chronos_revision: str


def build_tenant_hybrid(panel: pd.DataFrame, settings: MLSettings, *, horizon: int, plans: pd.DataFrame | None = None,
                        events: pd.DataFrame | None = None, models: tuple[str, ...] = DEFAULT_MODELS,
                        scenario: InventoryScenario = DEFAULT_SCENARIO, predict: Predictor | None = None) -> TenantHybrid:
    panel = panel.assign(unique_id=panel["unique_id"].astype(str), ds=pd.to_datetime(panel["ds"]))
    y = panel["y"].to_numpy(dtype=float)
    if panel.duplicated(["unique_id", "ds"]).any() or not np.isfinite(y).all() or (y < 0).any():
        raise ValueError("Training needs finite nonnegative sales and unique SKU-weeks")
    fit, calibration, validation = split_origins(panel["ds"], horizon, settings.zero_shot_min_observations)
    engine = predict or foundation_predictor(settings)
    basis = [_training_rows(panel, origin, horizon, settings, engine, plans, events, models) for origin in fit]
    routes = select_routes(pd.concat(basis, ignore_index=True), horizon, scenario)
    rows = pd.concat([_apply_routes(part, routes) for part in basis], ignore_index=True)
    later = [
        pd.concat([_training_rows(panel, origin, horizon, settings, engine, plans, events, models, routes)
                   for origin in origins], ignore_index=True) for origins in (calibration, validation)
    ]
    trained = fit_hybrid(rows, *later, horizon=horizon, seed=settings.random_seed, scenario=scenario)
    trained.metrics["origins"] = {label: [str(pd.Timestamp(o).date()) for o in origins]
                                  for label, origins in zip(("fit", "calibration", "evaluation"), (fit, calibration, validation), strict=True)}
    return TenantHybrid(trained, routes, horizon, panel["ds"].max().date(), plans, events, models, settings.chronos_revision)
