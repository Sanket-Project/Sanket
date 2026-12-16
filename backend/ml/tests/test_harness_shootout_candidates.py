"""The 18 Nov model shootout: Timestral, Granite PatchTST-FM-r2 and Simons on the frozen harness.

The forecast tests load the real pinned weights from the local Hugging Face cache and
are skipped when a checkpoint is not cached, so CI without the weights stays green.
"""

import re
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch

from sanket_ml.config import FOUNDATION_CANDIDATES, MLSettings

SHOOTOUT = {
    "timestral_209m": ("mistralai/Timestral-209M", "9874d252ab0aae16f7f7c999f98f98d6ad7d8365"),
    "timestral_28m": ("mistralai/Timestral-28M", "49b26409ac87b5935539a5d8ffe7f397b720db47"),
    "patchtst_fm_r2": ("ibm-granite/granite-timeseries-patchtst-fm-r2",
                       "b125275f9204d37cbb81fe47b9cf5e08a521e829"),
    "simons_297m": ("abel-lab/Simons-297M", "335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a"),
}
CACHE = MLSettings().hf_cache_dir


def _cached(name: str) -> Path | None:
    repo, revision = SHOOTOUT[name]
    snapshot = CACHE / f"models--{repo.replace('/', '--')}" / "snapshots" / revision
    return snapshot if (snapshot / "model.safetensors").exists() else None


def _needs_weights(name: str):
    return pytest.mark.skipif(_cached(name) is None, reason=f"{name} weights are not cached")


def _contexts() -> list[np.ndarray]:
    rng = np.random.default_rng(7)
    weeks = np.arange(104)
    seasonal = 40 + 15 * np.sin(2 * np.pi * weeks / 52) + rng.normal(0, 3, 104)
    return [
        np.full(20, 10.0, dtype=np.float32),
        seasonal[-60:].astype(np.float32),
        np.clip(seasonal + rng.normal(0, 8, 104), 0, None).astype(np.float32),
    ]


def test_shootout_candidates_are_pinned_to_exact_revisions():
    for name, pin in SHOOTOUT.items():
        assert FOUNDATION_CANDIDATES[name] == pin
        assert re.fullmatch(r"[0-9a-f]{40}", pin[1])


@pytest.mark.parametrize("name", [pytest.param(n, marks=_needs_weights(n)) for n in SHOOTOUT])
def test_candidate_forecasts_three_ordered_finite_quantiles_per_sku_week(name):
    from sanket_ml.models.foundation.candidates import load_candidate

    quantiles = np.asarray(load_candidate(name, CACHE)(_contexts(), 13))

    assert quantiles.shape == (3, 13, 3)
    assert np.isfinite(quantiles).all()
    assert (quantiles[..., 0] <= quantiles[..., 1] + 1e-4).all()
    assert (quantiles[..., 1] <= quantiles[..., 2] + 1e-4).all()


@pytest.mark.parametrize("name", [pytest.param(n, marks=_needs_weights(n)) for n in SHOOTOUT])
def test_candidate_keeps_a_flat_series_near_its_level(name):
    from sanket_ml.models.foundation.candidates import load_candidate

    p50 = np.asarray(load_candidate(name, CACHE)([np.full(52, 10.0, dtype=np.float32)], 13))[0, :, 1]

    assert np.abs(p50 - 10.0).max() < 0.5


def _native(name: str, context: np.ndarray, horizon: int) -> np.ndarray:
    """P10/P50/P90 through each publisher's documented API, for one series."""
    checkpoint = _cached(name)
    with torch.inference_mode():
        if name.startswith("timestral"):
            from timestral import TimestralForecaster

            forecast = TimestralForecaster.from_pretrained(checkpoint, device="cpu").forecast(context, horizon)
            return np.stack([forecast.quantile(q)[0, 0].numpy() for q in (0.1, 0.5, 0.9)], axis=-1)
        if name.startswith("simons"):
            from simons import QUANTILES, Simons, forecast_series

            out = forecast_series(Simons.from_pretrained(checkpoint, device="cpu"), [context], horizon)[0]
            return out[:, [list(QUANTILES).index(q) for q in (0.1, 0.5, 0.9)]]
        from tsfm_public import PatchTSTFMForPrediction

        model = PatchTSTFMForPrediction.from_pretrained(checkpoint).eval()
        out = model(past_values=[torch.from_numpy(context)], prediction_length=horizon,
                    quantile_levels=[0.1, 0.5, 0.9])
        return out.quantile_outputs[0].squeeze(-1).T.numpy()


@pytest.mark.parametrize("name", [pytest.param(n, marks=_needs_weights(n)) for n in SHOOTOUT])
def test_candidate_matches_the_publishers_api_for_p10_p50_p90(name):
    from sanket_ml.models.foundation.candidates import load_candidate

    context = _contexts()[2]
    ours = np.asarray(load_candidate(name, CACHE)([context], 13))[0]

    np.testing.assert_allclose(ours, _native(name, context, 13), rtol=1e-4, atol=1e-3)


def test_provenance_records_the_shootout_runtimes():
    from benchmarks.harness.run import _provenance

    args = SimpleNamespace(dataset="swecha-demo", protocol="short", split="validation")
    versions = _provenance(args, {}, None, set())["versions"]

    assert {"timestral", "simons", "granite-tsfm", "transformers"} <= set(versions)
