from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import structlog

from prisma_ml.data.splits import TimeSplit, apply_split, walk_forward_splits
from prisma_ml.models.base import BaseForecaster, ForecastQuantiles
from prisma_ml.models.ensemble import pinball_loss

log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class BacktestMetrics:
    model_name: str
    fold: int
    mape: float
    smape: float
    wape: float
    rmse: float
    pinball_p10: float
    pinball_p50: float
    pinball_p90: float
    coverage_80: float  # fraction of y in [p10, p90]
    n_obs: int


def _safe_div(num: np.ndarray, den: np.ndarray) -> np.ndarray:
    out = np.zeros_like(num, dtype="float64")
    mask = den != 0
    out[mask] = num[mask] / den[mask]
    return out


def evaluate(
    y_true: np.ndarray,
    fc: ForecastQuantiles,
    *,
    model_name: str | None = None,
    fold: int = 0,
) -> BacktestMetrics:
    yt = np.asarray(y_true, dtype="float64")
    p50 = np.asarray(fc.p50, dtype="float64")
    p10 = np.asarray(fc.p10, dtype="float64")
    p90 = np.asarray(fc.p90, dtype="float64")
    n = len(yt)
    if n == 0:
        return BacktestMetrics(model_name or fc.model_name, fold, 0, 0, 0, 0, 0, 0, 0, 0, 0)

    abs_err = np.abs(yt - p50)
    mape = float(np.mean(_safe_div(abs_err, np.maximum(np.abs(yt), 1e-9))) * 100)
    smape = float(np.mean(_safe_div(2 * abs_err, np.abs(yt) + np.abs(p50) + 1e-9)) * 100)
    wape = float(abs_err.sum() / max(np.abs(yt).sum(), 1e-9) * 100)
    rmse = float(np.sqrt(np.mean((yt - p50) ** 2)))
    coverage = float(np.mean((yt >= p10) & (yt <= p90)))

    return BacktestMetrics(
        model_name=model_name or fc.model_name,
        fold=fold,
        mape=mape,
        smape=smape,
        wape=wape,
        rmse=rmse,
        pinball_p10=pinball_loss(yt, p10, 0.1),
        pinball_p50=pinball_loss(yt, p50, 0.5),
        pinball_p90=pinball_loss(yt, p90, 0.9),
        coverage_80=coverage,
        n_obs=n,
    )


def align_truth(val_df: pd.DataFrame, fc: ForecastQuantiles) -> tuple[np.ndarray, ForecastQuantiles]:
    val_df = val_df.copy()
    val_df["ds"] = pd.to_datetime(val_df["ds"])
    val_df["unique_id"] = val_df["unique_id"].astype(str)
    keys_truth = list(zip(val_df["unique_id"], val_df["ds"]))
    keys_fc = list(zip(fc.unique_id, [pd.Timestamp(d) for d in fc.ds]))
    lookup_fc = {k: i for i, k in enumerate(keys_fc)}

    matched_truth: list[float] = []
    idx_fc: list[int] = []
    for k, y in zip(keys_truth, val_df["y"].tolist()):
        if k in lookup_fc:
            matched_truth.append(float(y))
            idx_fc.append(lookup_fc[k])
    if not idx_fc:
        return np.empty(0), fc
    yt = np.asarray(matched_truth)
    aligned = ForecastQuantiles(
        unique_id=[fc.unique_id[i] for i in idx_fc],
        ds=[pd.Timestamp(fc.ds[i]) for i in idx_fc],
        p10=fc.p10[idx_fc],
        p50=fc.p50[idx_fc],
        p90=fc.p90[idx_fc],
        model_name=fc.model_name,
    )
    return yt, aligned


def walk_forward_backtest(
    panel: pd.DataFrame,
    forecaster_factory,
    *,
    horizon: int,
    n_splits: int = 5,
    freq: str = "W",
    static_features: pd.DataFrame | None = None,
) -> list[BacktestMetrics]:
    results: list[BacktestMetrics] = []
    splits = list(walk_forward_splits(panel, horizon=horizon, n_splits=n_splits, freq=freq))
    log.info("backtest.start", n_splits=len(splits))
    for split in splits:
        train, val = apply_split(panel, split)
        if train.empty or val.empty:
            continue
        model: BaseForecaster = forecaster_factory()
        model.fit(train, static_features=static_features)
        fc = model.predict(horizon=horizon)
        yt, fc_aligned = align_truth(val, fc)
        metrics = evaluate(yt, fc_aligned, fold=split.fold)
        results.append(metrics)
        log.info(
            "backtest.fold.done",
            fold=split.fold,
            model=metrics.model_name,
            wape=round(metrics.wape, 2),
            coverage_80=round(metrics.coverage_80, 3),
        )
    return results


def summarize(results: list[BacktestMetrics]) -> pd.DataFrame:
    rows = [
        {
            "model": r.model_name,
            "fold": r.fold,
            "mape": r.mape,
            "smape": r.smape,
            "wape": r.wape,
            "rmse": r.rmse,
            "pinball_p10": r.pinball_p10,
            "pinball_p50": r.pinball_p50,
            "pinball_p90": r.pinball_p90,
            "coverage_80": r.coverage_80,
            "n_obs": r.n_obs,
        }
        for r in results
    ]
    return pd.DataFrame(rows)
