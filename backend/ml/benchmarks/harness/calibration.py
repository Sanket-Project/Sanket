"""Conformal recalibration of the P10-P90 band — an audit experiment, not served.

Tested in the 2026-11-16 audit (accuracy_report.md, H3) and not shipped: on
M5 (2+ years of history) it brought Chronos-2's band from 75% to 80%, but on
swecha-demo (about a year of history, a volatile festive season) it narrowed
the band to 66-71%. Retry it gated on two or more years of history.

Background: chronos-t5's raw 80% band held only 58-70% of actuals in the
audit backtests. This module fits how far each tail of the band must move so that,
on the tenant's own recent history, about 10% of actuals fall below P10 and
about 10% above P90 (split conformal, one quantile per tail).

The calibration windows come from the tenant's past only: the caller forecasts
weeks it already has actuals for, from the history before them, and passes
those forecasts here. Nothing here looks at the weeks being forecast.

Offsets are in units of each series' recent mean (``series_scale``), so a
fast and a slow SKU share one pooled estimate. They are fitted per horizon
bucket; steps past the longest calibrated bucket reuse its offset.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

#: Horizon buckets (inclusive week ranges) the offsets are pooled over.
BUCKETS: tuple[tuple[int, int], ...] = ((1, 1), (2, 4), (5, 8), (9, 13), (14, 26), (27, 52))
#: Fewest calibration points a bucket needs before it gets its own offset.
MIN_POINTS = 20
TAIL = 0.1  # each tail of the nominal 80% band
RECENT_WEEKS = 13


@dataclass(frozen=True)
class BandCalibration:
    """Per-step offsets in scale units; positive widens the band."""

    lower: np.ndarray
    upper: np.ndarray
    points: int


def series_scale(contexts: Sequence[np.ndarray]) -> np.ndarray:
    """Mean of each series' last 13 weeks, never below one unit."""
    return np.array([max(float(np.mean(np.abs(c[-RECENT_WEEKS:]))) if len(c) else 0.0, 1.0) for c in contexts])


def _conformal_quantile(scores: np.ndarray) -> float:
    n = len(scores)
    level = min(1.0, math.ceil((n + 1) * (1 - TAIL)) / n)
    return float(np.quantile(scores, level, method="higher"))


def _bucket_steps(horizon: int) -> list[range]:
    return [range(lo - 1, min(hi, horizon)) for lo, hi in BUCKETS if lo <= horizon]


def fit_band_calibration(y: np.ndarray, p10: np.ndarray, p90: np.ndarray,
                         scale: np.ndarray) -> BandCalibration | None:
    """Fit tail offsets from backtest rows.

    ``y``, ``p10``, ``p90`` are ``(rows, horizon)``; ``scale`` is ``(rows,)``.
    NaN actuals are ignored. Returns ``None`` when there are too few points to
    say anything, in which case the band should be left as it is.
    """
    y, p10, p90 = (np.asarray(a, dtype=float) for a in (y, p10, p90))
    s = np.asarray(scale, dtype=float)[:, None]
    low_scores = (p10 - y) / s
    high_scores = (y - p90) / s
    ok = np.isfinite(low_scores) & np.isfinite(high_scores)
    if ok.sum() < MIN_POINTS:
        return None

    horizon = y.shape[1]
    lower = np.full(horizon, np.nan)
    upper = np.full(horizon, np.nan)
    for steps in _bucket_steps(horizon):
        cols = list(steps)
        mask = ok[:, cols]
        if mask.sum() >= MIN_POINTS:
            lower[cols] = _conformal_quantile(low_scores[:, cols][mask])
            upper[cols] = _conformal_quantile(high_scores[:, cols][mask])
    if np.isnan(lower[0]):  # the first bucket is thin: pool every step instead
        lower[:] = _conformal_quantile(low_scores[ok])
        upper[:] = _conformal_quantile(high_scores[ok])
    for i in range(1, horizon):  # a thin later bucket inherits the one before it
        if np.isnan(lower[i]):
            lower[i], upper[i] = lower[i - 1], upper[i - 1]
    return BandCalibration(lower=lower, upper=upper, points=int(ok.sum()))


def apply_band_calibration(p10: np.ndarray, p50: np.ndarray, p90: np.ndarray, scale: np.ndarray,
                           cal: BandCalibration | None) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Move each tail by its offset; keep 0 <= P10 <= P50 <= P90. P50 is untouched."""
    p10, p50, p90 = (np.asarray(a, dtype=float) for a in (p10, p50, p90))
    if cal is None:
        return p10, p50, p90
    horizon = p50.shape[1]
    idx = np.minimum(np.arange(horizon), len(cal.lower) - 1)
    s = np.asarray(scale, dtype=float)[:, None]
    q10 = np.clip(p10 - cal.lower[idx] * s, 0.0, None)
    q90 = p90 + cal.upper[idx] * s
    return np.minimum(q10, p50), p50, np.maximum(q90, p50)
