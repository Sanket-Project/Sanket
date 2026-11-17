"""Regressions for production review findings 5, 10, 18 and 31."""
from dataclasses import replace
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from sanket_ml.data.splits import walk_forward_splits
from sanket_ml.models.base import ForecastQuantiles
from sanket_ml.models.ensemble import StackedEnsemble, weighted_average


def forecast(name="a", ids=("A", "B")):
    n = len(ids)
    return ForecastQuantiles(list(ids), [pd.Timestamp("2026-10-26")] * n,
                            np.full(n, 8.), np.full(n, 10.), np.full(n, 12.), name)


def test_ensemble_renormalizes_each_key_and_keeps_union():
    a, b = forecast(), forecast("b", ("A", "C"))
    result = weighted_average([a, b], [.5, .5]).to_frame()
    assert set(result.unique_id) == {"A", "B", "C"}
    assert result.p50.tolist() == [10., 10., 10.]
    reverse = weighted_average([b, a], [.5, .5]).to_frame()
    pd.testing.assert_frame_equal(result, reverse)


@pytest.mark.parametrize("weights", [[0, 0], [-1, 2], [np.nan, 1], [np.inf, 1]])
def test_ensemble_rejects_invalid_weights(weights):
    with pytest.raises(ValueError, match="weight"):
        weighted_average([forecast(), forecast("b")], weights)


def test_ensemble_does_not_fabricate_weights_without_overlap():
    truth = pd.DataFrame({"unique_id": ["X"], "ds": [pd.Timestamp("2026-10-26")], "y": [10.]})
    with pytest.raises(ValueError, match="overlap"):
        StackedEnsemble().fit(truth, [forecast()])


def test_failed_weight_optimization_cannot_be_published(monkeypatch):
    from sanket_ml.models import ensemble
    monkeypatch.setattr(ensemble, "minimize", lambda *a, **kw:
                        SimpleNamespace(success=False, message="failed", x=np.array([1.]), fun=0.))
    truth = forecast().to_frame().rename(columns={"p50": "y"})
    with pytest.raises(RuntimeError, match="optimi"):
        StackedEnsemble().fit(truth, [forecast()])


@pytest.mark.parametrize("changes", [
    {"p10": np.array([11., 8.])}, {"p50": np.array([np.nan, 10.])},
    {"p90": np.array([9., 12.])}, {"p10": np.array([-1., 8.])},
    {"unique_id": ["A", "A"]}, {"p50": np.array([10.])},
])
def test_forecast_validation_rejects_invalid_outputs(changes):
    with pytest.raises(ValueError, match="Forecast"):
        replace(forecast(), **changes).validate()


def test_zero_demand_can_have_a_legitimate_zero_width_interval():
    replace(forecast(), p10=np.zeros(2), p50=np.zeros(2), p90=np.zeros(2)).validate()


def test_walk_forward_validation_windows_do_not_overlap():
    panel = pd.DataFrame({"ds": pd.date_range("2024-01-07", periods=104, freq="W")})
    splits = sorted(walk_forward_splits(panel, horizon=8, n_splits=3), key=lambda s:s.val_start)
    assert len(splits) == 3
    for left, right in zip(splits, splits[1:]):
        assert left.val_end < right.val_start
    assert all(s.val_end - s.val_start == pd.Timedelta(weeks=7) for s in splits)


@pytest.mark.parametrize(("wrapper", "prefix"), [("tft", "TFT"), ("nhits", "NHITS"), ("deepar", "DeepAR")])
def test_deep_wrappers_select_distinct_installed_quantiles(wrapper, prefix):
    from importlib import import_module
    module = import_module("sanket_ml.models.deep." + wrapper)
    cls = {"tft": "TFTForecaster", "nhits": "NHITSForecaster", "deepar": "DeepARForecaster"}[wrapper]
    cls = getattr(module, cls)
    frame = pd.DataFrame({"unique_id": ["A"], "ds": [pd.Timestamp("2026-10-26")],
                          prefix+"-lo-80.0": [2.], prefix+"-median": [5.], prefix+"-hi-80.0": [9.]})
    model = object.__new__(cls)
    model._fitted = True
    model._nf = SimpleNamespace(predict=lambda **kw: frame)
    fc = model.predict(horizon=1)
    assert (fc.p10[0], fc.p50[0], fc.p90[0]) == (2., 5., 9.)
    model._nf = SimpleNamespace(predict=lambda **kw: frame.drop(columns=[prefix+"-hi-80.0"]))
    with pytest.raises(ValueError, match="quantile"):
        model.predict(horizon=1)


@pytest.mark.parametrize(("wrapper", "name"), [("tft", "TFTForecaster"), ("nhits", "NHITSForecaster")])
def test_deep_training_has_a_time_ordered_early_stopping_window(monkeypatch, wrapper, name):
    from importlib import import_module
    module = import_module("sanket_ml.models.deep." + wrapper)
    model = getattr(module, name)(horizon=2, input_size=8, max_steps=2)
    assert model._model.early_stop_patience_steps > 0
    calls = []
    monkeypatch.setattr(module, "NeuralForecast", lambda **kw: SimpleNamespace(fit=lambda **args: calls.append(args)))
    model.fit(pd.DataFrame({"unique_id": "A", "ds": pd.date_range("2026-01-05", periods=24, freq="W-MON"), "y": 10.}))
    assert calls[0]["val_size"] == 2


def test_artifacts_are_verified_before_any_pickle_is_opened(monkeypatch, tmp_path):
    import uuid

    from sanket_ml.config import MLSettings
    from sanket_ml.inference import service as module
    from sanket_ml.inference.service import InferenceService
    tenant = uuid.uuid4()
    artifact = tmp_path / str(tenant) / "fashion" / "run"
    artifact.mkdir(parents=True)
    (artifact / "ensemble.joblib").write_bytes(b"untrusted pickle")
    settings = MLSettings(_env_file=None, artifact_root=tmp_path)
    service = object.__new__(InferenceService)
    service.settings = settings
    monkeypatch.setattr(module.joblib, "load", lambda *a: pytest.fail("Unverified pickle opened"))
    with pytest.raises(ValueError, match="manifest|sign"):
        service.forecast(tenant, "fashion", artifact, 2)


def test_artifact_lookup_rejects_another_tenants_path(tmp_path):
    import uuid

    from sanket_ml.config import MLSettings
    from sanket_ml.inference.api import ForecastRequest, _resolve_artifact_dir
    tenant, other = uuid.uuid4(), uuid.uuid4()
    path = tmp_path / str(other) / "fashion" / "run"
    path.mkdir(parents=True)
    req = ForecastRequest(tenant_id=tenant, industry="fashion", horizon=2, artifact_path=str(path))
    assert _resolve_artifact_dir(MLSettings(artifact_root=tmp_path), req) is None


def test_signed_manifest_detects_tampering_and_is_bound_to_tenant(tmp_path):
    from sanket_ml.models.artifacts import verify_manifest, write_manifest
    key = "local-test-signing-key-with-at-least-32-characters"
    (tmp_path / "ensemble.joblib").write_bytes(b"fixture")
    metadata = {"tenant_id": "tenant-A", "industry": "fashion", "state": "candidate"}
    write_manifest(tmp_path, metadata, key)
    assert verify_manifest(tmp_path, key, "tenant-A", "fashion")["state"] == "candidate"
    with pytest.raises(ValueError, match="tenant"):
        verify_manifest(tmp_path, key, "tenant-B", "fashion")
    (tmp_path / "ensemble.joblib").write_bytes(b"tampered")
    with pytest.raises(ValueError, match="digest"):
        verify_manifest(tmp_path, key, "tenant-A", "fashion")


@pytest.mark.parametrize("unsafe", [True, None])
def test_ml_database_role_guard_fails_closed(unsafe):
    from contextlib import contextmanager

    from sanket_ml.inference.service import InferenceService
    @contextmanager
    def transaction():
        yield SimpleNamespace(execute=lambda *a, **kw: SimpleNamespace(scalar=lambda: unsafe))
    service = object.__new__(InferenceService)
    service._engine = SimpleNamespace(begin=transaction)
    with pytest.raises(RuntimeError, match="isolation"):
        service.assert_tenant_isolation()


def test_ml_database_role_guard_accepts_verified_safe_role():
    from contextlib import contextmanager

    from sanket_ml.inference.service import InferenceService
    @contextmanager
    def transaction():
        yield SimpleNamespace(execute=lambda *a, **kw: SimpleNamespace(scalar=lambda: False))
    service = object.__new__(InferenceService)
    service._engine = SimpleNamespace(begin=transaction)
    service.assert_tenant_isolation()
