"""Forecast accuracy metrics on a scored-rows frame. Pure pandas/numpy.

A scored-rows frame has one row per forecast SKU-week:
``unique_id, ds, origin, h, y, p50, [p10, p90], [scale]``.
Percent metrics are 0-100. An undefined metric is ``None``, never 0.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

KEYS = ["unique_id", "ds", "origin"]


def _pinball(y: np.ndarray, q_hat: np.ndarray, q: float) -> float:
    d = y - q_hat
    return float(np.mean(np.maximum(q * d, (q - 1) * d)))


def mase_scale(history: np.ndarray, season: int = 52) -> tuple[float, int]:
    """In-sample naive MAE used as the MASE denominator, and the lag it used.

    Seasonal (lag ``season``) needs two full seasons of training history;
    shorter series fall back to lag 1. NaN when undefined or zero.
    """
    y = np.asarray(history, dtype=float)
    lag = season if len(y) >= 2 * season else 1
    if len(y) <= lag:
        return float("nan"), lag
    scale = float(np.mean(np.abs(y[lag:] - y[:-lag])))
    return (scale if scale > 1e-9 else float("nan")), lag


def score(rows: pd.DataFrame) -> dict:
    out: dict = dict.fromkeys(
        ["wape", "bias_pct", "mase", "pinball_p10", "pinball_p50", "pinball_p90",
         "coverage_p10_p90", "at_or_below_p90_pct", "width_pct"]
    )
    out.update(points=len(rows), series=int(rows["unique_id"].nunique()) if len(rows) else 0,
               mase_series_excluded=0)
    if not len(rows):
        return out
    y = rows["y"].to_numpy(dtype=float)
    p50 = rows["p50"].to_numpy(dtype=float)
    if not (np.isfinite(y).all() and np.isfinite(p50).all()):
        raise ValueError("actuals and p50 must be finite")
    total = float(np.abs(y).sum())
    if total > 0:
        out["wape"] = float(np.abs(p50 - y).sum() / total * 100)
        out["bias_pct"] = float((p50 - y).sum() / total * 100)
    out["pinball_p50"] = _pinball(y, p50, 0.5)
    if "scale" in rows:
        scales = rows["scale"].to_numpy(dtype=float)
        valid = np.isfinite(scales) & (scales > 1e-9)
        scaled = np.abs(p50[valid] - y[valid]) / scales[valid]
        by_series = rows.loc[valid, "unique_id"].to_frame().assign(error=scaled)
        series_errors = by_series.groupby("unique_id")["error"].mean()
        out["mase_series_excluded"] = out["series"] - len(series_errors)
        if not series_errors.empty:
            out["mase"] = float(series_errors.mean())
    if {"p10", "p90"} <= set(rows.columns) and rows[["p10", "p90"]].notna().all().all():
        p10 = rows["p10"].to_numpy(dtype=float)
        p90 = rows["p90"].to_numpy(dtype=float)
        out["pinball_p10"] = _pinball(y, p10, 0.1)
        out["pinball_p90"] = _pinball(y, p90, 0.9)
        out["coverage_p10_p90"] = float(((y >= p10) & (y <= p90)).mean() * 100)
        out["at_or_below_p90_pct"] = float((y <= p90).mean() * 100)
        if y.mean() > 0:
            out["width_pct"] = float((p90 - p10).mean() / y.mean() * 100)
    return out


def fva(model_rows: pd.DataFrame, baseline_rows: pd.DataFrame) -> float | None:
    """Forecast Value Added: baseline WAPE minus model WAPE on shared SKU-weeks."""
    shared = model_rows.merge(baseline_rows[KEYS + ["p50"]], on=KEYS, suffixes=("", "_base"))
    if shared.empty:
        return None
    m = score(shared)["wape"]
    b = score(shared.assign(p50=shared["p50_base"]))["wape"]
    return None if m is None or b is None else b - m
