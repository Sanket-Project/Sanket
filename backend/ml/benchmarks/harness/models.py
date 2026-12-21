"""Model adapters for the harness.

Every adapter is ``predict(train, horizon) -> frame`` with columns
``unique_id, ds, p50`` and, for probabilistic models, ``p10, p90``. It sees
training rows only and forecasts the ``horizon`` Mondays after each series'
last training week.

Heavy libraries are imported inside the adapters that need them, so the
baselines and the tests run without torch.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import pandas as pd

from sanket_ml.models.foundation.timestral import TIMESTRAL_CHECKPOINTS, predict_timestral

WEEK = pd.Timedelta(weeks=1)
QUANTILE_COLUMNS = ["p10", "p50", "p90"]


@dataclass(frozen=True)
class Adapter:
    name: str
    predict: Callable[[pd.DataFrame, int], pd.DataFrame]
    min_history: int = 1
    note: str = ""


def _future(group: pd.DataFrame, horizon: int) -> pd.DatetimeIndex:
    return pd.date_range(group["ds"].max() + WEEK, periods=horizon, freq="W-MON")


def _point_adapter(name: str, rule: Callable[[np.ndarray, int], np.ndarray], min_history: int, note: str) -> Adapter:
    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        pieces = []
        for uid, group in train.sort_values("ds").groupby("unique_id", sort=True):
            y = group["y"].to_numpy(dtype=float)
            pieces.append(pd.DataFrame({"unique_id": uid, "ds": _future(group, horizon), "p50": rule(y, horizon)}))
        return pd.concat(pieces, ignore_index=True)
    return Adapter(name, predict, min_history, note)


BASELINES: dict[str, Callable[[], Adapter]] = {
    "last_value": lambda: _point_adapter(
        "last_value", lambda y, h: np.full(h, y[-1]), 1, "last complete week, repeated"),
    "ma4": lambda: _point_adapter(
        "ma4", lambda y, h: np.full(h, y[-4:].mean()), 1, "mean of the last 4 weeks"),
    "ma13": lambda: _point_adapter(
        "ma13", lambda y, h: np.full(h, y[-13:].mean()), 1, "mean of the last 13 weeks"),
    "seasonal_naive": lambda: _point_adapter(
        "seasonal_naive", lambda y, h: y[-52:][np.arange(h) % 52], 52, "same week last year"),
}


def _chronos(settings) -> Adapter:
    """Use the serving model's censoring, context and direct quantile predictor."""
    from benchmarks.rolling_origin import chronos_training
    from sanket_ml.inference.zero_shot import ZeroShotForecaster

    forecaster = ZeroShotForecaster(settings)
    context_weeks = settings.zero_shot_default_context_weeks

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        train = chronos_training(train, settings)
        groups = list(train.sort_values("ds").groupby("unique_id", sort=True))
        arrays = {str(uid): g["y"].to_numpy(dtype=np.float32)[-context_weeks:] for uid, g in groups}
        p10, p50, p90 = forecaster._chronos_predict(arrays, horizon)
        # Same post-processing as ZeroShotForecaster.forecast.
        p10, p50 = np.clip(p10, 0.0, None), np.clip(p50, 0.0, None)
        p90 = np.maximum(p90, p50)
        p10 = np.minimum(p10, p50)
        pieces = [pd.DataFrame({"unique_id": uid, "ds": _future(g, horizon),
                                "p10": p10[i], "p50": p50[i], "p90": p90[i]})
                  for i, (uid, g) in enumerate(groups)]
        return pd.concat(pieces, ignore_index=True)

    note = f"{settings.chronos_repo}, direct quantiles, cross-learning={settings.zero_shot_cross_learning}, context {context_weeks}w"
    return Adapter("chronos", predict, int(settings.zero_shot_min_observations), note)


def _timestral(name: str, settings) -> Adapter:
    from benchmarks.rolling_origin import chronos_training

    repo, revision = TIMESTRAL_CHECKPOINTS[name]
    context_weeks = settings.zero_shot_default_context_weeks
    batch_size = min(settings.zero_shot_batch_size, 32)

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        train = chronos_training(train, settings)
        groups = list(train.sort_values("ds").groupby("unique_id", sort=True))
        histories = {uid: group["y"].to_numpy(dtype=np.float32)[-context_weeks:] for uid, group in groups}
        quantiles = dict(zip(QUANTILE_COLUMNS, predict_timestral(name, histories, horizon, batch_size), strict=True))
        pieces = [pd.DataFrame({"unique_id": uid, "ds": _future(group, horizon),
                                **{column: values[index] for column, values in quantiles.items()}})
                  for index, (uid, group) in enumerate(groups)]
        return pd.concat(pieces, ignore_index=True)

    note = f"{repo}@{revision}, target-only CPU quantiles, context {context_weeks}w, batch size {batch_size}"
    return Adapter(name, predict, int(settings.zero_shot_min_observations), note)


def _median_ensemble(name: str, first: Adapter, second: Adapter) -> Adapter:
    keys = ["unique_id", "ds"]

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        selected = keys + QUANTILE_COLUMNS
        left = first.predict(train, horizon)[selected]
        right = second.predict(train, horizon)[selected]
        matched = left.merge(right, on=keys, validate="one_to_one", suffixes=("_a", "_b"))
        if len(matched) != len(left) or len(matched) != len(right):
            raise ValueError("Median ensemble members must forecast the same SKU-weeks")
        for quantile in QUANTILE_COLUMNS:
            matched[quantile] = (matched[f"{quantile}_a"] + matched[f"{quantile}_b"]) / 2
        return matched[selected]

    return Adapter(name, predict, max(first.min_history, second.min_history),
                   f"pointwise median of {first.name} and {second.name}")


def _steps(frame: pd.DataFrame) -> pd.DataFrame:
    frame = frame.sort_values(["unique_id", "ds"])
    out = frame if {"p10", "p90"} <= set(frame.columns) else frame.assign(p10=frame["p50"], p90=frame["p50"])
    return out.assign(step=out.groupby("unique_id").cumcount())


def _scales(train: pd.DataFrame) -> pd.Series:
    from benchmarks.harness.calibration import series_scale

    groups = list(train.sort_values("ds").groupby("unique_id", sort=True))
    return pd.Series(series_scale([g["y"].to_numpy(dtype=float) for _, g in groups]),
                     index=[uid for uid, _ in groups])


def calibrated(base: Adapter, windows: int = 3, step: int = 4) -> Adapter:
    """Conformal band calibration fitted on the last ``windows`` backtests inside
    the training data (see ``benchmarks.harness.calibration``). A point-only
    model gets a band built around its P50."""
    from benchmarks.harness.calibration import apply_band_calibration, fit_band_calibration

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        last = train["ds"].max()
        cal_h = int(min(horizon, train.groupby("unique_id").size().max() - base.min_history))
        rows = []
        for k in range(windows if cal_h >= 1 else 0):
            cut = last + WEEK - (cal_h + k * step) * WEEK
            inner = train[train["ds"] < cut]
            sizes = inner.groupby("unique_id").size()
            inner = inner[inner["unique_id"].isin(sizes[sizes >= base.min_history].index)]
            if inner.empty:
                break
            fc = _steps(base.predict(inner, cal_h)).merge(
                train[["unique_id", "ds", "y"]], on=["unique_id", "ds"], how="left")
            rows.append(fc.assign(window=k, scale=fc["unique_id"].map(_scales(inner))))
        cal = None
        if rows:
            both = pd.concat(rows, ignore_index=True)
            wide = {c: both.pivot_table(index=["window", "unique_id"], columns="step", values=c, dropna=False)
                    for c in ("y", "p10", "p90")}
            scale = both.groupby(["window", "unique_id"])["scale"].first().reindex(wide["y"].index)
            cal = fit_band_calibration(wide["y"].to_numpy(), wide["p10"].to_numpy(), wide["p90"].to_numpy(),
                                       scale.to_numpy())
        fc = _steps(base.predict(train, horizon))
        grid = {c: fc.pivot(index="unique_id", columns="step", values=c) for c in ("p10", "p50", "p90")}
        scale = _scales(train).reindex(grid["p50"].index).to_numpy()
        q10, q50, q90 = apply_band_calibration(grid["p10"].to_numpy(), grid["p50"].to_numpy(),
                                               grid["p90"].to_numpy(), scale, cal)
        out = fc[["unique_id", "ds", "step"]].copy()
        index = grid["p50"].index.get_indexer(out["unique_id"])
        for c, arr in (("p10", q10), ("p50", q50), ("p90", q90)):
            out[c] = arr[index, out["step"].to_numpy()]
        return out.drop(columns="step")

    note = f"{base.note}; band calibrated on {windows} in-sample backtests"
    return Adapter(f"cal:{base.name}", predict, base.min_history, note)


def build(names: list[str], settings) -> dict[str, Adapter]:
    out: dict[str, Adapter] = {}
    for name in names:
        if name.startswith("median:"):
            members = name.removeprefix("median:").split("+")
            if len(members) != 2 or len(set(members)) != 2:
                raise ValueError("A median ensemble needs two distinct model names")
            first, second = build(members, settings).values()
            out[name] = _median_ensemble(name, first, second)
        elif name.startswith("cal") and ":" in name:  # cal:<model>, or calN:<model> for N windows
            prefix, inner = name.split(":", 1)
            windows = int(prefix[3:] or 3)
            out[name] = calibrated(build([inner], settings)[inner], windows=windows)
            out[name] = Adapter(name, out[name].predict, out[name].min_history, out[name].note)
        elif name in BASELINES:
            out[name] = BASELINES[name]()
        elif name in TIMESTRAL_CHECKPOINTS:
            out[name] = _timestral(name, settings)
        elif name in {"chronos", "chronos2", "chronos2_cross"}:
            if name != "chronos":
                options = {"zero_shot_cross_learning": name == "chronos2_cross"}
                adapter = _chronos(settings.model_copy(update=options))
                out[name] = Adapter(name, adapter.predict, adapter.min_history, adapter.note)
            else:
                out[name] = _chronos(settings)
        else:
            raise ValueError(f"unknown model '{name}'")
    return out
