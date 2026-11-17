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

WEEK = pd.Timedelta(weeks=1)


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
        if name in BASELINES:
            out[name] = BASELINES[name]()
        elif name == "chronos":
            out[name] = _chronos(settings)
        elif name.startswith("zoo:"):
            out[name] = _zoo(name.split(":", 1)[1])
        else:
            raise ValueError(f"unknown model '{name}'")
    return out
