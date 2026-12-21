"""Conformal recalibration of the P10-P90 band from a tenant's own backtests."""
from __future__ import annotations

import numpy as np

from benchmarks.harness.calibration import apply_band_calibration, fit_band_calibration, series_scale


def _coverage(y, p10, p90) -> float:
    return float(((y >= p10) & (y <= p90)).mean())


def test_a_band_that_is_too_narrow_is_widened_to_hold_eighty_percent():
    rng = np.random.default_rng(0)
    n, h = 400, 4
    y = rng.normal(100, 20, size=(n, h)).clip(0)
    p50 = np.full((n, h), 100.0)
    p10, p90 = p50 - 5, p50 + 5  # holds far fewer than 80% of actuals
    scale = np.full(n, 100.0)
    assert _coverage(y, p10, p90) < 0.3

    cal = fit_band_calibration(y, p10, p90, scale)
    q10, q50, q90 = apply_band_calibration(p10, p50, p90, scale, cal)

    assert 0.78 <= _coverage(y, q10, q90) <= 0.86
    assert (cal.lower > 0).all() and (cal.upper > 0).all()


def test_a_band_that_is_too_wide_is_narrowed_and_stays_ordered_and_nonnegative():
    rng = np.random.default_rng(1)
    n, h = 400, 3
    y = rng.normal(10, 1, size=(n, h)).clip(0)
    p50 = np.full((n, h), 10.0)
    p10, p90 = np.zeros((n, h)), np.full((n, h), 40.0)
    scale = np.full(n, 10.0)

    cal = fit_band_calibration(y, p10, p90, scale)
    q10, q50, q90 = apply_band_calibration(p10, p50, p90, scale, cal)

    assert (q90 - q10).mean() < (p90 - p10).mean()
    assert (q10 >= 0).all()
    assert (q10 <= q50).all() and (q50 <= q90).all()
    np.testing.assert_array_equal(q50, p50)


def test_steps_past_the_calibrated_horizon_reuse_the_last_bucket():
    rng = np.random.default_rng(2)
    y = rng.normal(50, 10, size=(200, 4))
    p50 = np.full_like(y, 50.0)
    cal = fit_band_calibration(y, p50 - 1, p50 + 1, np.full(200, 50.0))

    wide = np.full((5, 13), 50.0)
    q10, _, q90 = apply_band_calibration(wide - 1, wide, wide + 1, np.full(5, 50.0), cal)

    assert q10.shape == (5, 13)
    np.testing.assert_allclose(q90[:, 12] - q90[:, 3], 0.0)  # step 13 uses the 2-4 bucket
    np.testing.assert_allclose(q10[:, 12] - q10[:, 3], 0.0)


def test_lower_and_upper_tails_are_fitted_separately():
    """Demand is skewed: actuals that overshoot P90 should widen only the top."""
    rng = np.random.default_rng(3)
    n = 500
    y = (100 + rng.exponential(30, size=(n, 1)))  # never below 100
    p50 = np.full((n, 1), 100.0)
    cal = fit_band_calibration(y, p50 - 10, p50 + 10, np.full(n, 100.0))

    assert cal.upper[0] > 0.2
    assert cal.lower[0] < 0  # the bottom moves up, not down


def test_series_scale_is_the_recent_mean_with_a_one_unit_floor():
    contexts = [np.array([0.0] * 20 + [4.0] * 13), np.zeros(30), np.array([0.2, 0.4])]
    np.testing.assert_allclose(series_scale(contexts), [4.0, 1.0, 1.0])


def test_too_few_points_leave_the_band_unchanged():
    y = np.array([[5.0, 6.0]])
    cal = fit_band_calibration(y, y - 1, y + 1, np.array([5.0]))
    assert cal is None
