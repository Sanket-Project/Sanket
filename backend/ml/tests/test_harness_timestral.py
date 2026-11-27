import sys
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
import torch

from benchmarks.harness.models import build
from sanket_ml.config import MLSettings


@pytest.mark.parametrize(("name", "repo", "revision"), [
    ("timestral28", "mistralai/Timestral-28M", "49b26409ac87b5935539a5d8ffe7f397b720db47"),
    ("timestral209", "mistralai/Timestral-209M", "9874d252ab0aae16f7f7c999f98f98d6ad7d8365"),
])
def test_timestral_uses_pinned_checkpoint_and_emits_a_weekly_quantile_grid(monkeypatch, name, repo, revision):
    loads = []
    contexts = []

    class Forecaster:
        @classmethod
        def from_pretrained(cls, repo_id, *, revision, device):
            loads.append((repo_id, revision, device))
            return cls()

        def forecast(self, context, *, prediction_length):
            contexts.append(context.copy())
            center = np.repeat(context[:, -1:], prediction_length, axis=1)
            return SimpleNamespace(quantile=lambda level: torch.tensor(center[:, None, :] + {0.1: -1, 0.5: 0, 0.9: 1}[level]))

    monkeypatch.setitem(sys.modules, "timestral", SimpleNamespace(TimestralForecaster=Forecaster))
    dates = pd.date_range("2026-01-05", periods=4, freq="W-MON")
    train = pd.DataFrame({"unique_id": ["b"] * 3 + ["a"] * 4, "ds": [*dates[1:], *dates],
                          "y": [4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0]})
    settings = MLSettings(censoring_enabled=False, zero_shot_default_context_weeks=3, zero_shot_batch_size=2)
    adapter = build([name], settings)[name]
    assert not loads

    result = adapter.predict(train, 2)
    pd.testing.assert_frame_equal(result, adapter.predict(train, 2))

    assert loads == [(repo, revision, "cpu")]
    np.testing.assert_array_equal(contexts[0], [[8, 9, 10], [4, 5, 6]])
    assert result["unique_id"].tolist() == ["a", "a", "b", "b"]
    assert result["ds"].tolist() == list(pd.date_range("2026-02-02", periods=2, freq="W-MON")) * 2
    assert result[["p10", "p50", "p90"]].values.tolist() == [[9, 10, 11]] * 2 + [[5, 6, 7]] * 2
    assert adapter.min_history == settings.zero_shot_min_observations
