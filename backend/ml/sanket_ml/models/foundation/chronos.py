from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from sanket_ml.config import MLSettings, get_ml_settings
from sanket_ml.data.calendar import anchored_freq
from sanket_ml.inference.zero_shot import predict_chronos
from sanket_ml.models.base import BaseForecaster, ForecastQuantiles
from sanket_ml.registry import ModelSpec, register


class ChronosForecaster(BaseForecaster):
    """Offline Chronos forecasts through the shared, batched serving predictor."""

    name = "chronos"
    supports_probabilistic = True
    supports_covariates = False

    def __init__(
        self,
        repo: str | None = None,
        num_samples: int = 100,
        temperature: float = 1.0,
        top_k: int = 50,
        top_p: float = 1.0,
        freq: str = "W",
        context_len: int = 512,
        **kwargs: Any,
    ) -> None:
        super().__init__(
            repo=repo, num_samples=num_samples, temperature=temperature,
            top_k=top_k, top_p=top_p, freq=freq, context_len=context_len, **kwargs,
        )
        settings = get_ml_settings()
        self._repo = repo or settings.chronos_repo
        self._num_samples = num_samples
        self._temperature = temperature
        self._top_k = top_k
        self._top_p = top_p
        self._freq = freq
        self._context_len = context_len
        self._history: pd.DataFrame | None = None

    def fit(self, train: pd.DataFrame, static_features: pd.DataFrame | None = None) -> ChronosForecaster:
        self._history = train[["unique_id", "ds", "y"]].copy()
        self._history["ds"] = pd.to_datetime(self._history["ds"])
        self._fitted = True
        return self

    def predict(
        self,
        horizon: int,
        future_exog: pd.DataFrame | None = None,
        level: tuple[int, ...] = (10, 50, 90),
    ) -> ForecastQuantiles:
        self._require_fitted()
        assert self._history is not None
        settings = get_ml_settings()
        if self._repo != settings.chronos_repo:
            settings = MLSettings.model_validate({
                **settings.model_dump(), "chronos_repo": self._repo, "chronos_revision": "",
            })

        context = {
            str(uid): series.sort_values("ds")["y"].to_numpy(dtype=np.float32)[-self._context_len:]
            for uid, series in self._history.groupby("unique_id", sort=False)
        }
        p10, p50, p90 = predict_chronos(
            settings, context, horizon, self._num_samples,
            temperature=self._temperature, top_k=self._top_k, top_p=self._top_p,
        )

        max_ds = self._history["ds"].max()
        # Continue the history's own weekday (Monday buckets), not pandas' Sunday "W".
        freq = anchored_freq(self._freq, max_ds)
        future_dates = pd.date_range(
            max_ds + pd.tseries.frequencies.to_offset(freq),
            periods=horizon,
            freq=freq,
        )

        uid_col: list[str] = []
        ds_col: list[pd.Timestamp] = []
        p10_flat: list[float] = []
        p50_flat: list[float] = []
        p90_flat: list[float] = []
        for i, uid in enumerate(context):
            for t in range(horizon):
                uid_col.append(uid)
                ds_col.append(future_dates[t])
                p10_flat.append(float(p10[i, t]))
                p50_flat.append(float(p50[i, t]))
                p90_flat.append(float(p90[i, t]))

        p50_arr = np.clip(np.asarray(p50_flat, dtype="float32"), 0.0, None)
        return ForecastQuantiles(
            unique_id=uid_col,
            ds=ds_col,
            p10=np.clip(np.asarray(p10_flat, dtype="float32"), 0.0, None),
            p50=p50_arr,
            p90=np.maximum(np.asarray(p90_flat, dtype="float32"), p50_arr),
            model_name="chronos",
        )


register(
    ModelSpec(
        name="chronos",
        factory=ChronosForecaster,
        family="foundation",
        cold_start_friendly=True,
        default_weight=1.2,
    )
)
