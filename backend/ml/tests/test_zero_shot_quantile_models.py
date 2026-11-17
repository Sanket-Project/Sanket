"""Chronos-Bolt and Chronos-2 serve through their direct quantile heads.

Audit 2026-11-16 Phase 3: both beat chronos-t5-small on every validation set,
and their 80% band held 81-93% of actuals against t5-small's 64%. They predict
quantiles directly, so serving must not push them through the sampling path.
"""
from __future__ import annotations

import numpy as np
import pytest
import torch
from chronos import Chronos2Pipeline

from sanket_ml.config import MLSettings
from sanket_ml.inference import zero_shot


class _FakeBolt:
    """Shape of ChronosBoltPipeline.predict_quantiles: (N, H, Q) tensor."""

    def __init__(self):
        self.calls: list[dict] = []

    def predict_quantiles(self, ctx, prediction_length, quantile_levels, **kwargs):
        self.calls.append({"n": len(ctx), "levels": list(quantile_levels), **kwargs})
        last = torch.tensor([float(c[-1]) for c in ctx]).view(-1, 1, 1)
        offsets = torch.tensor([-1.0, 0.0, 1.0]).view(1, 1, 3)
        q = (last + offsets).repeat(1, prediction_length, 1)
        return q, q[..., 1]


class _FakeChronos2(Chronos2Pipeline):
    """Shape of Chronos2Pipeline.predict_quantiles: one (1, H, Q) tensor per series."""

    def __init__(self):  # no weights
        self.calls: list[dict] = []

    def predict_quantiles(self, ctx, prediction_length, quantile_levels, **kwargs):
        self.calls.append({"n": len(ctx), **kwargs})
        out = [torch.tensor([[[c[-1] - 2, c[-1], c[-1] + 2]] * prediction_length], dtype=torch.float32) for c in ctx]
        return out, [o[..., 1] for o in out]


def _arrays(n):
    return {f"s{i}": np.array([5.0, float(i)], dtype=np.float32) for i in range(n)}


def test_a_quantile_model_is_asked_for_p10_p50_p90_in_bounded_batches(monkeypatch):
    fake = _FakeBolt()
    monkeypatch.setattr(zero_shot, "get_chronos_pipeline", lambda settings=None: fake)
    forecaster = zero_shot.ZeroShotForecaster(MLSettings(zero_shot_batch_size=4))

    p10, p50, p90 = forecaster._chronos_predict(_arrays(10), horizon=3, num_samples=20)

    assert [c["n"] for c in fake.calls] == [4, 4, 2]
    assert all(c["levels"] == [0.1, 0.5, 0.9] for c in fake.calls)
    np.testing.assert_allclose(p50[:, 0], np.arange(10))
    np.testing.assert_allclose(p10[:, 2], np.arange(10) - 1)
    np.testing.assert_allclose(p90[:, 1], np.arange(10) + 1)
    assert p50.shape == (10, 3)


def test_chronos2_outputs_are_stacked_and_cross_learning_follows_the_setting(monkeypatch):
    fake = _FakeChronos2()
    monkeypatch.setattr(zero_shot, "get_chronos_pipeline", lambda settings=None: fake)
    forecaster = zero_shot.ZeroShotForecaster(MLSettings(zero_shot_cross_learning=True))

    p10, p50, p90 = forecaster._chronos_predict(_arrays(5), horizon=2, num_samples=20)

    assert fake.calls[0]["cross_learning"] is True
    np.testing.assert_allclose(p50[:, 1], np.arange(5))
    np.testing.assert_allclose(p90[:, 0] - p10[:, 0], 4.0)


def test_cross_learning_is_not_sent_to_models_that_lack_it(monkeypatch):
    fake = _FakeBolt()
    monkeypatch.setattr(zero_shot, "get_chronos_pipeline", lambda settings=None: fake)
    forecaster = zero_shot.ZeroShotForecaster(MLSettings(zero_shot_cross_learning=True))

    forecaster._chronos_predict(_arrays(2), horizon=2, num_samples=20)

    assert "cross_learning" not in fake.calls[0]


def test_the_loader_resolves_any_chronos_family_with_a_pinned_revision(monkeypatch, tmp_path):
    from chronos import BaseChronosPipeline

    calls = []
    monkeypatch.setattr(zero_shot, "_CHRONOS_PIPELINE", None)
    monkeypatch.setattr(BaseChronosPipeline, "from_pretrained",
                        classmethod(lambda cls, *a, **kw: calls.append((a, kw)) or object()))
    settings = MLSettings(chronos_repo="amazon/chronos-2", hf_cache_dir=tmp_path)

    zero_shot.get_chronos_pipeline(settings)

    assert calls[0][0] == ("amazon/chronos-2",)
    assert calls[0][1]["revision"] == "29ec3766d36d6f73f0696f85560a422f50e8498c"


@pytest.mark.parametrize("repo,revision", [
    ("amazon/chronos-bolt-small", "772f3d25d38aec6d914c8949dab4462e2d46f5d8"),
    ("amazon/chronos-2", "29ec3766d36d6f73f0696f85560a422f50e8498c"),
])
def test_new_repos_resolve_to_immutable_commits(repo, revision):
    assert MLSettings(chronos_repo=repo).chronos_revision == revision


def test_lineage_says_quantiles_were_predicted_not_sampled(monkeypatch):
    fake = _FakeBolt()
    monkeypatch.setattr(zero_shot, "get_chronos_pipeline", lambda settings=None: fake)
    forecaster = zero_shot.ZeroShotForecaster(MLSettings())
    import uuid

    result = forecaster.forecast(tenant_id=uuid.uuid4(), industry="fashion", horizon=2,
                                 series_context={"A": [1.0] * 12})

    assert result.lineage["num_samples"] is None
    assert result.lineage["quantile_method"] == "direct"


def test_serving_defaults_to_chronos2_with_cross_learning(monkeypatch):
    """Chosen on validation in the 2026-11-16 audit (lowest P10+P50+P90 pinball loss on
    swecha-demo, sample-ethnicwear and M5). Deployments that pin ML_CHRONOS_REPO keep theirs."""
    for name in ("ML_CHRONOS_REPO", "ML_ZERO_SHOT_CROSS_LEARNING", "ML_CHRONOS_REVISION"):
        monkeypatch.delenv(name, raising=False)
    settings = MLSettings(_env_file=None)
    assert settings.chronos_repo == "amazon/chronos-2"
    assert settings.zero_shot_cross_learning is True
    assert settings.chronos_revision == "29ec3766d36d6f73f0696f85560a422f50e8498c"
