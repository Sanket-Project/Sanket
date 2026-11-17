"""The ``cal:`` wrapper calibrates any adapter on its own training history only."""
import numpy as np
import pandas as pd

from benchmarks.harness.models import Adapter, build, calibrated


def noisy_panel(weeks=60, n=30, seed=0):
    rng = np.random.default_rng(seed)
    ds = pd.date_range("2025-01-06", periods=weeks, freq="W-MON")
    return pd.concat([pd.DataFrame({"unique_id": f"S{i}", "ds": ds, "y": rng.poisson(20, weeks).astype(float), "observed": 1})
                      for i in range(n)])


def narrow_band(seen: list):
    """P50 = 20 with a one-unit band; records every training window it is given."""
    def predict(train, horizon):
        seen.append(train["ds"].max())
        out = []
        for uid, g in train.groupby("unique_id"):
            ds = pd.date_range(g.ds.max() + pd.Timedelta(weeks=1), periods=horizon, freq="W-MON")
            out.append(pd.DataFrame({"unique_id": uid, "ds": ds, "p10": 19.0, "p50": 20.0, "p90": 21.0}))
        return pd.concat(out, ignore_index=True)
    return Adapter("narrow", predict, 8)


def test_calibration_widens_a_narrow_band_using_training_weeks_only():
    p = noisy_panel()
    seen = []
    adapter = calibrated(narrow_band(seen))
    cutoff = p.ds.max() - pd.Timedelta(weeks=7)
    train = p[p.ds < cutoff]

    forecast = adapter.predict(train, 8)

    assert max(seen) == train.ds.max()  # never saw a week at or after the cutoff
    assert len(seen) > 1  # the calibration windows were forecast too
    assert (forecast["p90"] - forecast["p10"]).min() > 2.0
    assert (forecast["p10"] <= forecast["p50"]).all() and (forecast["p50"] <= forecast["p90"]).all()
    test = p[p.ds >= cutoff].merge(forecast, on=["unique_id", "ds"])
    holds = ((test.y >= test.p10) & (test.y <= test.p90)).mean()
    assert 0.65 <= holds <= 0.95


def test_cal_prefix_builds_a_wrapped_adapter():
    adapters = build(["cal:ma4"], settings=None)
    assert adapters["cal:ma4"].name == "cal:ma4"
