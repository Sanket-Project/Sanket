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

from sanket_ml.config import FOUNDATION_CANDIDATES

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
    """The serving path: same censoring, context length, seed and sampling code."""
    from benchmarks.rolling_origin import chronos_training
    from sanket_ml.inference.zero_shot import ZeroShotForecaster

    forecaster = ZeroShotForecaster(settings)
    context_weeks = settings.zero_shot_default_context_weeks

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        train = chronos_training(train, settings)
        groups = list(train.sort_values("ds").groupby("unique_id", sort=True))
        arrays = {str(uid): g["y"].to_numpy(dtype=np.float32)[-context_weeks:] for uid, g in groups}
        p10, p50, p90 = forecaster._chronos_predict(arrays, horizon, settings.zero_shot_num_samples)
        # Same post-processing as ZeroShotForecaster.forecast.
        p10, p50 = np.clip(p10, 0.0, None), np.clip(p50, 0.0, None)
        p90 = np.maximum(p90, p50)
        p10 = np.minimum(p10, p50)
        pieces = [pd.DataFrame({"unique_id": uid, "ds": _future(g, horizon),
                                "p10": p10[i], "p50": p50[i], "p90": p90[i]})
                  for i, (uid, g) in enumerate(groups)]
        return pd.concat(pieces, ignore_index=True)

    note = f"{settings.chronos_repo}, {settings.zero_shot_num_samples} samples, context {context_weeks}w"
    return Adapter("chronos", predict, int(settings.zero_shot_min_observations), note)


#: Newer Chronos releases, pinned to the commits cached on 2026-11-16.
FOUNDATION: dict[str, tuple[str, str, bool]] = {
    "chronos_bolt_small": ("amazon/chronos-bolt-small", "772f3d25d38aec6d914c8949dab4462e2d46f5d8", False),
    "chronos2": ("amazon/chronos-2", "29ec3766d36d6f73f0696f85560a422f50e8498c", False),
    "chronos2_cross": ("amazon/chronos-2", "29ec3766d36d6f73f0696f85560a422f50e8498c", True),
}


def _foundation(name: str, settings) -> Adapter:
    """A quantile-native Chronos model on the serving path's inputs (censoring, 104-week context)."""
    import torch
    from chronos import BaseChronosPipeline, Chronos2Pipeline

    from benchmarks.rolling_origin import chronos_training

    repo, revision, cross = FOUNDATION[name]
    pipe = BaseChronosPipeline.from_pretrained(repo, revision=revision, device_map="cpu",
                                               torch_dtype=torch.float32, cache_dir=str(settings.hf_cache_dir))
    context_weeks = settings.zero_shot_default_context_weeks

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        train = chronos_training(train, settings)
        groups = list(train.sort_values("ds").groupby("unique_id", sort=True))
        ctx = [torch.tensor(g["y"].to_numpy(dtype=np.float32)[-context_weeks:]) for _, g in groups]
        levels = [0.1, 0.5, 0.9]
        with torch.no_grad():
            if isinstance(pipe, Chronos2Pipeline):
                q, _ = pipe.predict_quantiles(ctx, prediction_length=horizon, quantile_levels=levels,
                                              cross_learning=cross, batch_size=256)
                q = np.stack([x[0].numpy() for x in q])
            else:
                q = np.concatenate([pipe.predict_quantiles(ctx[i:i + 256], prediction_length=horizon,
                                                           quantile_levels=levels)[0].numpy()
                                    for i in range(0, len(ctx), 256)])
        p10, p50, p90 = (np.clip(q[..., i], 0.0, None) for i in range(3))
        p90, p10 = np.maximum(p90, p50), np.minimum(p10, p50)
        pieces = [pd.DataFrame({"unique_id": uid, "ds": _future(g, horizon),
                                "p10": p10[i], "p50": p50[i], "p90": p90[i]})
                  for i, (uid, g) in enumerate(groups)]
        return pd.concat(pieces, ignore_index=True)

    note = f"{repo}@{revision[:8]}{', cross-learning across the tenant' if cross else ''}, context {context_weeks}w"
    return Adapter(name, predict, int(settings.zero_shot_min_observations), note)


def _foundation_candidate(name: str, settings) -> Adapter:
    from benchmarks.rolling_origin import chronos_training
    from sanket_ml.models.foundation.candidates import BATCH_SIZE, load_candidate

    predictor = load_candidate(name, settings.hf_cache_dir)
    context_weeks = settings.zero_shot_default_context_weeks

    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        train = chronos_training(train, settings)
        groups = list(train.sort_values("ds").groupby("unique_id", sort=True))
        contexts = [group["y"].to_numpy(dtype=np.float32)[-context_weeks:] for _, group in groups]
        quantiles = np.asarray(predictor(contexts, horizon))
        if quantiles.shape != (len(groups), horizon, 3) or not np.isfinite(quantiles).all():
            raise ValueError(f"{name}: expected three finite quantiles per SKU-week")
        p10, p50, p90 = np.maximum(quantiles, 0).transpose(2, 0, 1)
        pieces = [
            pd.DataFrame({"unique_id": uid, "ds": _future(group, horizon),
                          "p10": np.minimum(p10[i], p50[i]), "p50": p50[i],
                          "p90": np.maximum(p90[i], p50[i])})
            for i, (uid, group) in enumerate(groups)
        ]
        return pd.concat(pieces, ignore_index=True)

    repo, revision = FOUNDATION_CANDIDATES[name]
    note = f"{repo}@{revision}, CPU batch size {BATCH_SIZE}, independent SKU histories, context {context_weeks}w"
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


def _zoo(registry_name: str, min_history: int = 12) -> Adapter:
    """A registered sanket_ml model, fitted on the training window and asked to predict."""
    def predict(train: pd.DataFrame, horizon: int) -> pd.DataFrame:
        from sanket_ml import registry

        model = registry.get(registry_name).factory(horizon=horizon, freq="W")
        model.fit(train.copy(), static_features=None)
        forecast = model.predict(horizon=horizon)
        forecast.validate()
        return forecast.to_frame()[["unique_id", "ds", "p10", "p50", "p90"]]
    return Adapter(f"zoo:{registry_name}", predict, min_history, "registered wrapper, default parameters")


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
        elif name in FOUNDATION:
            out[name] = _foundation(name, settings)
        elif name in FOUNDATION_CANDIDATES:
            out[name] = _foundation_candidate(name, settings)
        elif name in BASELINES:
            out[name] = BASELINES[name]()
        elif name == "chronos":
            out[name] = _chronos(settings)
        elif name.startswith("zoo:"):
            out[name] = _zoo(name.split(":", 1)[1])
        else:
            raise ValueError(f"unknown model '{name}'")
    return out
