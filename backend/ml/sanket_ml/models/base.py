from __future__ import annotations

import abc
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd


@dataclass(frozen=True, slots=True)
class ForecastQuantiles:
    """Probabilistic forecast output."""
    unique_id: list[str]
    ds: list[pd.Timestamp]
    p10: np.ndarray
    p50: np.ndarray
    p90: np.ndarray
    model_name: str

    def validate(self) -> None:
        """Reject malformed model output before blending, writing, or serving it."""
        n = len(self.unique_id)
        if n == 0 or len(self.ds) != n:
            raise ValueError("Forecast keys must be nonempty and aligned")
        keys = [(str(uid), pd.Timestamp(ds)) for uid, ds in zip(self.unique_id, self.ds)]
        if any(not uid or pd.isna(ds) for uid, ds in keys) or len(set(keys)) != n:
            raise ValueError("Forecast keys must be valid and unique")
        arrays = [np.asarray(a, dtype=float) for a in (self.p10, self.p50, self.p90)]
        if any(a.shape != (n,) or not np.isfinite(a).all() or (a < 0).any() for a in arrays):
            raise ValueError("Forecast quantiles must be aligned, finite and nonnegative")
        if (arrays[0] > arrays[1]).any() or (arrays[1] > arrays[2]).any():
            raise ValueError("Forecast quantiles must satisfy p10 <= p50 <= p90")

    def to_frame(self) -> pd.DataFrame:
        return pd.DataFrame(
            {
                "unique_id": self.unique_id,
                "ds": self.ds,
                "p10": self.p10,
                "p50": self.p50,
                "p90": self.p90,
                "model_name": self.model_name,
            }
        )


class BaseForecaster(abc.ABC):
    """Common interface for every SANKET forecaster."""

    name: str = "base"
    supports_probabilistic: bool = True
    supports_covariates: bool = False
    requires_gpu: bool = False

    def __init__(self, **kwargs: Any) -> None:
        self.params: dict[str, Any] = dict(kwargs)
        self._fitted: bool = False

    @abc.abstractmethod
    def fit(
        self,
        train: pd.DataFrame,
        static_features: pd.DataFrame | None = None,
    ) -> BaseForecaster:
        """Fit on a long-format panel with columns: unique_id, ds, y (+ exogenous)."""

    @abc.abstractmethod
    def predict(
        self,
        horizon: int,
        future_exog: pd.DataFrame | None = None,
        level: tuple[int, ...] = (10, 50, 90),
    ) -> ForecastQuantiles:
        """Forecast `horizon` periods forward for every series the model knows."""

    @property
    def is_fitted(self) -> bool:
        return self._fitted

    def _require_fitted(self) -> None:
        if not self._fitted:
            raise RuntimeError(f"{self.name}: predict() called before fit()")

    def save(self, path: str) -> None:
        import joblib
        joblib.dump(self, path)

    @classmethod
    def load(cls, path: str) -> BaseForecaster:
        import joblib
        return joblib.load(path)
