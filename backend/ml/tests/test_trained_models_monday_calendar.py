"""Test Monday alignment for Chronos-2 and walk-forward evaluation."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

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


def test_chronos_wrapper_uses_shared_predictor_and_monday_dates(monkeypatch):
    from sanket_ml.models.foundation import chronos

    def predict(settings, contexts, horizon):
        assert settings.chronos_repo == "amazon/chronos-2"
        assert horizon == 3
        assert {key: len(history) for key, history in contexts.items()} == {"A": 16, "B": 16}
        return tuple(np.full((2, horizon), value) for value in (2, 3, 4))

    monkeypatch.setattr(chronos, "predict_chronos", predict)
    forecast = chronos.ChronosForecaster(context_len=16).fit(_monday_panel()).predict(3)
    assert _dates(forecast) == ["2026-08-31", "2026-09-07", "2026-09-14"]
    forecast.validate()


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
