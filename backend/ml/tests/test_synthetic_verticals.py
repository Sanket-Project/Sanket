"""The seeded five-vertical panel: each vertical carries the demand shape SANKET sells to."""

import numpy as np
import pandas as pd
import pytest

from benchmarks.harness.datasets import _validate
from benchmarks.harness.protocol import short_origins
from benchmarks.harness.segments import _sb_class
from benchmarks.harness.synthetic_verticals import VERTICALS, generate


@pytest.fixture(scope="module")
def generated():
    return generate()


def _series(panel, static, vertical):
    ids = static.loc[static["vertical"] == vertical, "unique_id"]
    return {uid: g.sort_values("ds") for uid, g in panel[panel["unique_id"].isin(ids)].groupby("unique_id")}


def test_panel_is_a_valid_contiguous_weekly_snapshot(generated):
    panel, static = generated
    _validate(panel)
    assert (panel["y"] == panel["y"].round()).all()
    assert pd.Timestamp(panel["ds"].max()) == pd.Timestamp("2026-10-26")
    for _, group in panel.groupby("unique_id"):
        gaps = group["ds"].sort_values().diff().dropna()
        assert (gaps == pd.Timedelta(weeks=1)).all()
    assert static.groupby("vertical").size().to_dict() == dict.fromkeys(VERTICALS, 40)


def test_same_seed_gives_identical_panels_and_another_seed_does_not(generated):
    panel, _ = generated
    pd.testing.assert_frame_equal(panel, generate()[0])
    assert not panel["y"].equals(generate(seed=1)[0]["y"])


def test_frozen_protocol_has_validation_and_test_origins(generated):
    split = short_origins(generated[0])
    assert len(split["test"]) == 3
    assert len(split["validation"]) >= 6


def test_agro_demand_sits_in_sowing_windows_with_off_season_zeros(generated):
    panel, static = generated
    for group in _series(panel, static, "agro").values():
        week = group["ds"].dt.isocalendar().week.to_numpy()
        in_window = ((week >= 22) & (week <= 30)) | ((week >= 40) & (week <= 47))
        y = group["y"].to_numpy()
        assert y[in_window].sum() > 0.8 * y.sum()
        assert (y[~in_window] == 0).mean() > 0.5


def test_hardware_and_slow_pharma_are_intermittent(generated):
    panel, static = generated
    hardware = [_sb_class(g["y"].to_numpy(float)) for g in _series(panel, static, "hardware").values()]
    assert np.mean([c in {"intermittent", "lumpy"} for c in hardware]) > 0.8
    slow = static.loc[static["pattern"] == "pharma_slow", "unique_id"]
    classes = [_sb_class(g["y"].to_numpy(float)) for uid, g in panel.groupby("unique_id") if uid in set(slow)]
    assert len(classes) >= 10
    assert np.mean([c in {"intermittent", "lumpy"} for c in classes]) > 0.6


def test_electronics_launches_peak_early_then_decay(generated):
    panel, static = generated
    launches = static.loc[static["pattern"] == "electronics_launch", "unique_id"]
    assert len(launches) >= 15
    for uid in launches:
        y = panel.loc[panel["unique_id"] == uid].sort_values("ds")["y"].to_numpy(float)
        smooth = np.convolve(y, np.ones(4) / 4, mode="valid")
        assert int(np.argmax(smooth)) < 16
        assert y[-8:].mean() < 0.7 * smooth.max()


def test_apparel_repeats_its_festive_season_every_year(generated):
    panel, static = generated
    ids = static.loc[static["vertical"] == "apparel", "unique_id"]
    weekly = panel[panel["unique_id"].isin(ids)].groupby("ds")["y"].sum()
    weekly = weekly[weekly.index >= weekly.index.max() - pd.Timedelta(weeks=103)].to_numpy(float)
    assert np.corrcoef(weekly[:52], weekly[52:])[0, 1] > 0.6
