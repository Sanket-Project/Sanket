"""Trained-path models must forecast on the history's own Monday weeks.

The loader buckets sales into Monday weeks, but the training pipeline builds
every model with the unanchored pandas ``freq="W"`` (Sundays). A forecast dated
on Sundays matches none of the Monday actuals, so it can be neither scored nor
blended. These tests call each wrapper the way ``TrainingPipeline.init_models``
does: Monday history, ``freq="W"``.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest
import torch

from sanket_ml.data.splits import apply_split, walk_forward_splits
from sanket_ml.training.backtest import BacktestMetrics, scoreboard

LAST_MONDAY = pd.Timestamp("2026-08-24")
NEXT_MONDAYS = ["2026-08-31", "2026-09-07", "2026-09-14"]


def _monday_panel(weeks: int = 40) -> pd.DataFrame:
    rng = np.random.default_rng(3)
    ds = pd.date_range(end=LAST_MONDAY, periods=weeks, freq="W-MON")
    frames = []
    for uid, level in (("A", 120.0), ("B", 40.0)):
        y = np.clip(level + 10 * np.sin(np.arange(weeks) / 2) + rng.normal(0, 3, weeks), 0, None)
        frames.append(pd.DataFrame({"unique_id": uid, "ds": ds, "y": y}))
    return pd.concat(frames, ignore_index=True)


def _dates(fc) -> list[str]:
    return sorted({pd.Timestamp(d).date().isoformat() for d in fc.ds})


def test_seasonal_naive_fits_and_forecasts_the_next_monday_weeks():
    from sanket_ml.models.statistical.naive import SeasonalNaiveForecaster

    model = SeasonalNaiveForecaster(freq="W", season_length=4, n_jobs=1).fit(_monday_panel())
    fc = model.predict(horizon=3)

    assert _dates(fc) == NEXT_MONDAYS
    fc.validate()


def test_croston_fits_and_forecasts_the_next_monday_weeks_without_a_worker_pool(monkeypatch):
    from statsforecast import StatsForecast

    from sanket_ml.models.statistical.croston import CrostonForecaster

    def fail_if_parallel(*args, **kwargs):
        pytest.fail("Default Croston forecasts must avoid the process pool")

    monkeypatch.setattr(StatsForecast, "_forecast_parallel", fail_if_parallel)
    monkeypatch.setattr(StatsForecast, "_fit_parallel", fail_if_parallel)
    monkeypatch.setattr(StatsForecast, "_predict_parallel", fail_if_parallel)
    model = CrostonForecaster(freq="W").fit(_monday_panel())
    fc = model.predict(horizon=3)

    assert _dates(fc) == NEXT_MONDAYS
    fc.validate()
    # The interval comes from in-sample residuals, so it must have real width.
    assert (fc.p90 > fc.p10).all()


def test_ets_forecasts_the_next_monday_weeks():
    from sanket_ml.models.statistical.ets import ETSForecaster

    model = ETSForecaster(freq="W", season_length=4, n_jobs=1).fit(_monday_panel())
    fc = model.predict(horizon=3)

    assert _dates(fc) == NEXT_MONDAYS
    fc.validate()


def test_chronos_wrapper_forecasts_the_next_monday_weeks_in_bounded_batches(monkeypatch):
    from sanket_ml.config import MLSettings
    from sanket_ml.inference import zero_shot
    from sanket_ml.models.foundation import chronos
    from sanket_ml.models.foundation.chronos import ChronosForecaster

    batch_sizes = []
    settings = MLSettings(zero_shot_batch_size=16, zero_shot_max_sample_paths=4)

    class FakePipeline:
        def predict(self, contexts, prediction_length, num_samples, **options):
            assert options["temperature"] == 0.75
            batch_sizes.append(len(contexts))
            return torch.ones(len(contexts), num_samples, prediction_length)

    monkeypatch.setattr(chronos, "get_ml_settings", lambda: settings)
    monkeypatch.setattr(zero_shot, "get_chronos_pipeline", lambda settings: FakePipeline())
    model = ChronosForecaster(freq="W", num_samples=4, temperature=0.75).fit(_monday_panel())
    fc = model.predict(horizon=3)

    assert batch_sizes == [1, 1]
    assert fc.unique_id == ["A"] * 3 + ["B"] * 3
    assert _dates(fc) == NEXT_MONDAYS
    fc.validate()


def test_nhits_forecasts_the_next_monday_weeks():
    from sanket_ml.models.deep.nhits import NHITSForecaster

    model = NHITSForecaster(horizon=3, input_size=8, max_steps=1, freq="W").fit(_monday_panel())
    fc = model.predict(horizon=3)

    assert _dates(fc) == NEXT_MONDAYS


def test_walk_forward_folds_score_every_horizon_week_of_monday_history():
    panel = _monday_panel(weeks=60)

    folds = list(walk_forward_splits(panel, horizon=13, n_splits=2, freq="W"))

    assert len(folds) == 2
    for split in folds:
        train, val = apply_split(panel, split)
        assert val["ds"].nunique() == 13
        # No week may fall between the training end and the first scored week.
        assert val["ds"].min() - train["ds"].max() == pd.Timedelta(weeks=1)
    _, latest = apply_split(panel, folds[0])
    assert latest["ds"].max() == LAST_MONDAY


def test_scoreboard_metrics_stay_numeric_when_mape_is_undefined():
    """Zero-sales weeks make MAPE undefined on every fold; the table must still round."""
    rows = [
        BacktestMetrics("seasonal_naive", fold, None, 10.0, 20.0, 5.0, 1.0, 2.0, 3.0, 0.8, 26)
        for fold in (1, 2)
    ]

    board = scoreboard(rows)

    assert board["mape"].dtype.kind == "f"
    assert board["mape"].round(3).isna().all()


@pytest.mark.parametrize("freq", ["D", "M"])
def test_non_weekly_frequencies_are_left_alone(freq):
    from sanket_ml.data.calendar import anchored_freq

    assert anchored_freq(freq, LAST_MONDAY) == freq
    assert anchored_freq("W", LAST_MONDAY) == "W-MON"


def test_deep_quantile_heads_that_cross_are_rearranged_in_order():
    """Independently trained quantile outputs may cross; the forecast must not."""
    from sanket_ml.models.deep.quantiles import interval_quantiles

    frame = pd.DataFrame(
        {"NHITS-lo-80.0": [5.0, 1.0], "NHITS-median": [3.0, 2.0], "NHITS-hi-80.0": [4.0, -1.0]}
    )

    p10, p50, p90 = interval_quantiles(frame, "NHITS")

    assert p10.tolist() == [3.0, 0.0]
    assert p50.tolist() == [4.0, 1.0]
    assert p90.tolist() == [5.0, 2.0]
