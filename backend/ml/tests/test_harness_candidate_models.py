
import numpy as np
import pandas as pd
import pytest

from benchmarks.harness.models import build
from sanket_ml.config import MLSettings


@pytest.fixture
def panel():
    return pd.DataFrame({
        "unique_id": ["B", "A", "B"],
        "ds": pd.to_datetime(["2026-06-08", "2026-06-08", "2026-06-01"]),
        "y": [2.0, 5.0, 4.0],
    })


@pytest.mark.parametrize("name", ["t0_gamma", "tirex2_fevbench"])
def test_candidate_uses_shared_loader_and_scores_the_right_sku_weeks(name, panel, monkeypatch):
    from sanket_ml.models.foundation import candidates

    calls = []
    settings = MLSettings(zero_shot_min_observations=8, zero_shot_default_context_weeks=13)

    def load(model_name, cache_dir):
        calls.append((model_name, cache_dir))

        def predict(contexts, horizon):
            assert horizon == 2
            assert [values.tolist() for values in contexts] == [[5.0], [4.0, 2.0]]
            return np.array([[[-1, 2, 3], [1, 4, 6]], [[9, 10, 11], [12, 13, 15]]])

        return predict

    monkeypatch.setattr(candidates, "load_candidate", load)
    adapter = build([name], settings)[name]
    forecasts = adapter.predict(panel, 2)

    assert calls == [(name, settings.hf_cache_dir)]
    assert adapter.min_history == 8
    assert forecasts["unique_id"].tolist() == ["A", "A", "B", "B"]
    assert forecasts["ds"].dt.strftime("%Y-%m-%d").tolist() == [
        "2026-06-15", "2026-06-22", "2026-06-15", "2026-06-22",
    ]
    assert forecasts[["p10", "p50", "p90"]].to_numpy().tolist() == [
        [0, 2, 3], [1, 4, 6], [9, 10, 11], [12, 13, 15],
    ]


def test_two_model_median_aligns_skus_and_keeps_probabilistic_output(panel, monkeypatch):
    from sanket_ml.models.foundation import candidates

    def load(name, cache_dir):
        value = 2 if name == "t0_gamma" else 6
        return lambda contexts, horizon: np.tile([value - 1, value, value + 1],
                                                 (len(contexts), horizon, 1))

    monkeypatch.setattr(candidates, "load_candidate", load)
    name = "median:t0_gamma+tirex2_fevbench"
    adapter = build([name], MLSettings())[name]
    forecasts = adapter.predict(panel, 2)
    assert forecasts[["p10", "p50", "p90"]].to_numpy().tolist() == [[3, 4, 5]] * 4
