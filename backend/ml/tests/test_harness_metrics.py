import numpy as np
import pandas as pd
import pytest

from benchmarks.harness.metrics import fva, mase_scale, score


def rows(**cols):
    n = len(cols["y"])
    base = {"unique_id": ["A"] * n, "ds": pd.date_range("2026-01-05", periods=n, freq="W-MON"),
            "origin": pd.Timestamp("2026-01-05"), "h": list(range(1, n + 1)), "scale": [np.nan] * n}
    return pd.DataFrame({**base, **cols})


def test_hand_computed_point_metrics():
    r = score(rows(y=[10.0, 30.0], p50=[12.0, 24.0]))
    assert r["points"] == 2 and r["series"] == 1
    assert r["wape"] == pytest.approx(20.0)        # (2 + 6) / 40
    assert r["bias_pct"] == pytest.approx(-10.0)   # (2 - 6) / 40
    assert r["pinball_p50"] == pytest.approx(2.0)  # mean(0.5*2, 0.5*6)
    assert r["coverage_p10_p90"] is None and r["pinball_p10"] is None and r["width_pct"] is None


def test_interval_metrics():
    r = score(rows(y=[10.0, 30.0], p50=[12.0, 24.0], p10=[9.0, 20.0], p90=[15.0, 28.0]))
    assert r["coverage_p10_p90"] == pytest.approx(50.0)
    assert r["width_pct"] == pytest.approx(35.0)    # mean width 7 / mean demand 20
    assert r["pinball_p10"] == pytest.approx(0.55)  # mean(0.1*1, 0.1*10)
    assert r["pinball_p90"] == pytest.approx(1.15)  # mean(0.1*5, 0.9*2)
    assert r["at_or_below_p90_pct"] == pytest.approx(50.0)


def test_zero_demand_is_undefined_not_zero():
    r = score(rows(y=[0.0, 0.0], p50=[1.0, 2.0]))
    assert r["wape"] is None and r["bias_pct"] is None


def test_mase_averages_series_and_counts_excluded():
    a = rows(y=[10.0, 10.0], p50=[12.0, 12.0], scale=[4.0, 4.0])                    # MAE 2 / 4 = 0.5
    b = rows(y=[5.0, 5.0], p50=[8.0, 8.0], scale=[2.0, 2.0]).assign(unique_id="B")  # 3 / 2 = 1.5
    c = rows(y=[1.0, 1.0], p50=[1.0, 1.0]).assign(unique_id="C")                    # no scale
    r = score(pd.concat([a, b, c]))
    assert r["mase"] == pytest.approx(1.0) and r["mase_series_excluded"] == 1


def test_mase_scales_each_error_using_its_own_origin():
    data = rows(y=[4.0, 4.0, 100.0], p50=[2.0, 2.0, 0.0], scale=[1.0, 4.0, np.nan])
    data["origin"] = pd.date_range("2026-01-05", periods=3, freq="W-MON")

    result = score(data)

    assert result["mase"] == pytest.approx((2.0 / 1.0 + 2.0 / 4.0) / 2)
    assert result["mase_series_excluded"] == 0


def test_mase_scale_uses_seasonal_lag_only_with_two_seasons():
    y = np.arange(120, dtype=float)
    assert mase_scale(y) == (pytest.approx(52.0), 52)
    assert mase_scale(y[:60]) == (pytest.approx(1.0), 1)
    scale, _ = mase_scale(np.zeros(60))
    assert np.isnan(scale)


def test_fva_scores_only_shared_rows():
    model = rows(y=[10.0, 10.0], p50=[10.0, 10.0])
    naive = rows(y=[10.0, 10.0], p50=[12.0, 100.0]).iloc[:1]
    assert fva(model, naive) == pytest.approx(20.0)
    assert fva(model, naive.iloc[:0]) is None


def test_empty_rows():
    assert score(rows(y=[], p50=[]))["points"] == 0
