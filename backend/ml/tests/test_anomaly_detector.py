import numpy as np
import pandas as pd
import pytest

from sanket_ml.models.anomaly_detector import SalesAnomalyDetector


def test_long_weekly_series_uses_isolation_forest(monkeypatch):
    weeks = pd.date_range("2022-01-03", periods=120, freq="W-MON")
    rng = np.random.default_rng(42)
    seasonal = 20 * np.sin(2 * np.pi * np.arange(len(weeks)) / 52)
    sales = pd.Series(100 + seasonal + rng.normal(0, 2, len(weeks)), index=weeks)
    detector = SalesAnomalyDetector()

    def fail_on_fallback(_series):
        pytest.fail("A 120-week series must use STL and Isolation Forest")

    monkeypatch.setattr(detector, "_zscore_detect", fail_on_fallback)

    rows = detector.detect(sales)

    assert [row.ds for row in rows] == [week.date().isoformat() for week in weeks]
    assert all(0 <= row.anomaly_score <= 1 for row in rows)
    assert any(row.is_anomaly for row in rows)
