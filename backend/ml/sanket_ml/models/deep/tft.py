from __future__ import annotations

from typing import Any

import pandas as pd
import structlog
from neuralforecast import NeuralForecast
from neuralforecast.losses.pytorch import MQLoss
from neuralforecast.models import TFT

from sanket_ml.config import get_ml_settings
from sanket_ml.data.calendar import anchored_freq
from sanket_ml.models.base import BaseForecaster, ForecastQuantiles
from sanket_ml.models.deep.quantiles import interval_quantiles
from sanket_ml.registry import ModelSpec, register

log = structlog.get_logger(__name__)


class TFTForecaster(BaseForecaster):
    """Temporal Fusion Transformer — handles static, known-future, and
    observed-past covariates simultaneously with attention-based feature selection."""

    name = "tft"
    supports_probabilistic = True
    supports_covariates = True
    requires_gpu = False  # works on CPU but slow

    def __init__(
        self,
        horizon: int = 26,
        input_size: int = 104,
        hidden_size: int = 64,
        n_head: int = 4,
        attn_dropout: float = 0.1,
        dropout: float = 0.1,
        max_steps: int = 1000,
        batch_size: int = 64,
        learning_rate: float = 1e-3,
        freq: str = "W",
        quantiles: tuple[float, ...] = (0.1, 0.5, 0.9),
        **kwargs: Any,
    ) -> None:
        super().__init__(
            horizon=horizon,
            input_size=input_size,
            hidden_size=hidden_size,
            n_head=n_head,
            max_steps=max_steps,
            batch_size=batch_size,
            learning_rate=learning_rate,
            freq=freq,
            quantiles=quantiles,
            **kwargs,
        )
        self._horizon = horizon
        self._input_size = input_size
        self._freq = freq
        self._quantiles = list(quantiles)
        self._nf: NeuralForecast | None = None
        settings = get_ml_settings()
        accelerator = "auto" if settings.device == "auto" else settings.device
        self._model = TFT(
            h=horizon,
            input_size=input_size,
            hidden_size=hidden_size,
            n_head=n_head,
            attn_dropout=attn_dropout,
            dropout=dropout,
            loss=MQLoss(quantiles=list(quantiles)),
            max_steps=max_steps,
            early_stop_patience_steps=3,
            val_check_steps=min(50, max_steps),
            batch_size=batch_size,
            learning_rate=learning_rate,
            random_seed=settings.random_seed,
            accelerator=accelerator,
            enable_progress_bar=False,
            scaler_type="robust",
        )

    def fit(
        self,
        train: pd.DataFrame,
        static_features: pd.DataFrame | None = None,
    ) -> TFTForecaster:
        df = train[["unique_id", "ds", "y"]].copy()
        df["ds"] = pd.to_datetime(df["ds"])
        self._nf = NeuralForecast(models=[self._model], freq=anchored_freq(self._freq, df["ds"].min()))
        self._nf.fit(df=df, static_df=static_features, val_size=self._horizon)
        self._fitted = True
        return self

    def predict(
        self,
        horizon: int,
        future_exog: pd.DataFrame | None = None,
        level: tuple[int, ...] = (10, 50, 90),
    ) -> ForecastQuantiles:
        self._require_fitted()
        assert self._nf is not None
        fc = self._nf.predict(futr_df=future_exog)
        p10, p50, p90 = interval_quantiles(fc, "TFT")
        result = ForecastQuantiles(
            unique_id=fc["unique_id"].astype(str).tolist(),
            ds=pd.to_datetime(fc["ds"]).tolist(),
            p10=p10,
            p50=p50,
            p90=p90,
            model_name="tft",
        )
        result.validate()
        return result


register(
    ModelSpec(
        name="tft",
        factory=TFTForecaster,
        family="deep",
        supports_covariates=True,
        default_weight=1.2,
    )
)
