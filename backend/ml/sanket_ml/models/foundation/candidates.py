"""Offline CPU predictors for pinned foundation checkpoints."""

from collections.abc import Callable
from functools import lru_cache
from pathlib import Path

import numpy as np

from sanket_ml.config import FOUNDATION_CANDIDATES

QUANTILES = (0.1, 0.5, 0.9)
BATCH_SIZE = 64


@lru_cache(maxsize=len(FOUNDATION_CANDIDATES))
def load_candidate(
    name: str, cache_dir: Path,
) -> Callable[[list[np.ndarray], int], np.ndarray]:
    """Load cached weights once and return quantiles shaped (series, horizon, 3)."""
    from huggingface_hub import snapshot_download

    repo, revision = FOUNDATION_CANDIDATES[name]
    checkpoint = Path(snapshot_download(
        repo, revision=revision, cache_dir=cache_dir, local_files_only=True,
    ))
    loaders = {"t0_gamma": _load_t0, "tirex2_fevbench": _load_tirex2, "timestral_209m": _load_timestral,
               "timestral_28m": _load_timestral, "patchtst_fm_r2": _load_patchtst_fm, "simons_297m": _load_simons}
    return loaders[name](checkpoint)


def _left_padded(contexts: list[np.ndarray]) -> np.ndarray:
    """Right-align histories of different lengths; NaN marks the weeks before a SKU existed."""
    padded = np.full((len(contexts), max(map(len, contexts))), np.nan, dtype=np.float32)
    for row, values in enumerate(contexts):
        padded[row, -len(values):] = values
    return padded


def _load_timestral(checkpoint: Path):
    import torch
    from timestral import TimestralForecaster

    model = TimestralForecaster.from_pretrained(checkpoint, device="cpu")

    def predict(contexts: list[np.ndarray], horizon: int) -> np.ndarray:
        batches = []
        with torch.inference_mode():
            for start in range(0, len(contexts), BATCH_SIZE):
                # Publisher defaults: mirrored averaging and non-negative clipping.
                forecast = model.forecast(_left_padded(contexts[start : start + BATCH_SIZE]), horizon)
                batches.append(np.stack([forecast.quantile(q)[:, 0].numpy() for q in QUANTILES], axis=-1))
        return np.concatenate(batches, axis=0)

    return predict


def _load_simons(checkpoint: Path):
    import torch
    from simons import QUANTILES as LEVELS
    from simons import Simons, forecast_series

    model = Simons.from_pretrained(checkpoint, device="cpu")
    indices = [[round(level, 6) for level in LEVELS].index(q) for q in QUANTILES]

    def predict(contexts: list[np.ndarray], horizon: int) -> np.ndarray:
        with torch.inference_mode():
            forecasts = forecast_series(model, list(contexts), horizon, batch_size=BATCH_SIZE)
        return np.stack([forecast[:, indices] for forecast in forecasts])

    return predict


def _load_patchtst_fm(checkpoint: Path):
    import torch
    from tsfm_public import PatchTSTFMForPrediction

    model = PatchTSTFMForPrediction.from_pretrained(checkpoint).eval()

    def predict(contexts: list[np.ndarray], horizon: int) -> np.ndarray:
        batches = []
        with torch.inference_mode():
            for start in range(0, len(contexts), BATCH_SIZE):
                series = [torch.from_numpy(np.ascontiguousarray(c)) for c in contexts[start : start + BATCH_SIZE]]
                out = model(past_values=series, prediction_length=horizon, quantile_levels=list(QUANTILES))
                # Each output is (quantile, horizon, 1).
                batches.extend(q.squeeze(-1).T.numpy() for q in out.quantile_outputs)
        return np.stack(batches)

    return predict


def _load_t0(checkpoint: Path):
    from t0.torch import T0Forecaster

    model = T0Forecaster.from_pretrained(checkpoint, local_files_only=True).eval()

    def predict(contexts: list[np.ndarray], horizon: int) -> np.ndarray:
        batches = []
        for start in range(0, len(contexts), BATCH_SIZE):
            batch = contexts[start : start + BATCH_SIZE]
            width = max(map(len, batch))
            padded = np.full((len(batch), width), np.nan, dtype=np.float32)
            for row, values in enumerate(batch):
                padded[row, -len(values):] = values
            forecast = model.predict(padded, horizon, QUANTILES, trim_leading_missing=True)
            batches.append(forecast.quantiles.detach().cpu().numpy())
        return np.concatenate(batches, axis=0)

    return predict


def _load_tirex2(checkpoint: Path):
    import torch
    from tirex2 import TimeseriesType, load_model

    model = load_model(checkpoint, device="cpu")
    levels = [round(float(level), 6) for level in model.quantiles]
    quantile_indices = [levels.index(level) for level in QUANTILES]

    def predict(contexts: list[np.ndarray], horizon: int) -> np.ndarray:
        series = [
            TimeseriesType(torch.from_numpy(values[None, :]), None, None) for values in contexts
        ]
        # The pinned library decorates its residual blocks with torch.compile
        # even with load_model(compile=False). Use eager CPU inference here.
        with torch.compiler.set_stance("force_eager"):
            forecasts = model.forecast(
                series, prediction_length=horizon, output_type="numpy", batch_size=BATCH_SIZE,
            )
        return np.stack([forecast[0, quantile_indices, :].T for forecast in forecasts])

    return predict
