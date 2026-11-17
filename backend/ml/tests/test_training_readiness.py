"""Behavioral regressions for training isolation, freshness and metrics."""
import numpy as np
import pandas as pd
import pytest

from sanket_ml.models.base import ForecastQuantiles
from sanket_ml.training.backtest import _mase, evaluate


def panel():
    frames = []
    for uid in ["A", "B", "C"]:
        y = 20 + np.arange(80) % 9
        frames.append(pd.DataFrame({"unique_id": uid,
            "ds": pd.date_range("2024-01-01", periods=80, freq="W-MON"),
            "y": y.astype(float), "y_raw": y.astype(float), "revenue": y * 100.,
            "observed": 1, "is_censored": 0, "unknown_numeric": y * 2.,
            "y_lag_attack": y * 3.}))
    return pd.concat(frames, ignore_index=True)


def test_lightgbm_never_learns_contemporaneous_or_full_frame_features(monkeypatch):
    from sanket_ml.models.gradient_boost import lightgbm_forecaster as module
    monkeypatch.setitem(module._DEFAULT_PARAMS, "num_threads", 1)
    train = panel()
    model = module.LightGBMForecaster(num_boost_round=3, early_stopping_rounds=1).fit(train)
    forbidden = {"y_raw", "revenue", "observed", "is_censored", "unknown_numeric", "adi", "cv2", "y_lag_attack"}
    assert not set(model._feature_cols) & forbidden
    fc = model.predict(horizon=2)
    fc.validate()
    assert min(fc.ds) == train.ds.max() + pd.Timedelta(weeks=1)


def test_undefined_accuracy_is_not_zero_error():
    assert _mase(np.array([10.]), np.array([100.]), season_length=52) is None
    empty = ForecastQuantiles([], [], np.array([]), np.array([]), np.array([]), "empty")
    result = evaluate(np.array([]), empty)
    assert result.wape is None
    assert result.coverage_80 is None
    assert result.mase is None
    zero = ForecastQuantiles(["A"], [pd.Timestamp("2026-10-26")],
                             np.array([0.]), np.array([1.]), np.array([2.]), "zero")
    result = evaluate(np.array([0.]), zero)
    assert result.wape is None
    assert result.mape is None


def test_mase_without_training_scale_does_not_use_holdout_as_its_denominator():
    assert _mase(np.arange(10.), np.arange(10.)+2., season_length=52) is None


def test_default_stockout_policy_does_not_guess_availability():
    from sanket_ml.config import MLSettings
    assert MLSettings(_env_file=None).censoring_heuristic_when_missing is False


def test_training_pipeline_separates_validation_test_and_refits_latest_history(monkeypatch, tmp_path):
    import json
    import uuid
    from contextlib import nullcontext
    from datetime import UTC, datetime
    from types import SimpleNamespace

    import joblib

    from sanket_ml.data.loader import TimeSeriesPanel
    from sanket_ml.models.gradient_boost import lightgbm_forecaster as lgb_module
    from sanket_ml.training import pipeline as module

    raw = panel()
    # Explicit stock availability so preprocessing has actual information.
    raw["in_stock_frac"] = 1.
    raw.loc[raw.index[60], "y"] = 0.
    raw.loc[raw.index[60], "in_stock_frac"] = 0.
    pipeline = object.__new__(module.TrainingPipeline)
    pipeline.settings = SimpleNamespace(artifact_root=tmp_path, censoring_enabled=True,
        censoring_availability_threshold=.5, censoring_heuristic_when_missing=False,
        censoring_local_window=8, censoring_seasonal_period=52, censoring_min_history=8)
    tenant = uuid.uuid4()
    cfg = module.TrainConfig(tenant, "fashion", horizon_weeks=4, n_cv_splits=0, freq="W-MON")
    frozen = datetime(2026, 10, 29, tzinfo=UTC)
    monkeypatch.setattr(module, "datetime", SimpleNamespace(now=lambda **kw: frozen))
    for name in ["log_params", "log_metric", "log_artifacts"]:
        monkeypatch.setattr(module.mlflow, name, lambda *a, **kw: None)
    monkeypatch.setattr(module.mlflow, "start_run", lambda **kw: nullcontext())
    pipeline.load_panel = lambda cfg: (TimeSeriesPanel(raw, tenant, "fashion", "W-MON", raw.ds.min(), raw.ds.max()), pd.DataFrame())
    monkeypatch.setitem(lgb_module._DEFAULT_PARAMS, "num_threads", 1)
    pipeline.init_models = lambda cfg: [lgb_module.LightGBMForecaster(num_boost_round=3, early_stopping_rounds=1)]
    corrected = []
    original_correction = pipeline.correct_demand
    def capture_correction(p):
        corrected.append(p.data.copy())
        return original_correction(p)
    pipeline.correct_demand = capture_correction
    validation_dates = []
    original_ensemble = pipeline.fit_ensemble
    def capture_ensemble(models, val, h):
        validation_dates.extend(val.ds.unique())
        return original_ensemble(models, val, h)
    pipeline.fit_ensemble = capture_ensemble
    result = pipeline.run(cfg)
    dates = sorted(raw.ds.unique())
    assert corrected[0].ds.max() < dates[-8]
    assert set(validation_dates) == set(dates[-8:-4])
    assert result.holdout_metrics["ensemble"].n_obs == 12
    manifest = json.loads((__import__('pathlib').Path(result.artifact_path) / "manifest.json").read_text())
    assert manifest["state"] == "candidate"
    assert manifest["history_end"] == (raw.ds.max() + pd.Timedelta(weeks=1)).date().isoformat()
    saved = joblib.load(__import__('pathlib').Path(result.artifact_path) / "lightgbm.joblib")
    fc = saved.predict(horizon=4)
    assert min(fc.ds) == raw.ds.max() + pd.Timedelta(weeks=1)
    second = pipeline.run(cfg)
    assert second.artifact_path != result.artifact_path


def test_partial_training_failure_does_not_silently_publish_a_degraded_stack():
    from sanket_ml.training.pipeline import TrainingPipeline
    class Fails:
        name = "broken"
        def fit(self, *args, **kw):
            raise ValueError("training defect")
    p = object.__new__(TrainingPipeline)
    with pytest.raises(RuntimeError, match="broken"):
        p.fit_models(panel(), [Fails()], None)


def test_backtest_clones_keep_nondefault_hyperparameters(monkeypatch):
    import uuid

    from sanket_ml.training import pipeline as module
    class Configured:
        name = "configured"
        def __init__(self, **params):
            self.params = params
    candidate = Configured(horizon=4, freq="W-MON", window=7)
    def capture(raw, forecaster_factory, **kwargs):
        assert forecaster_factory().params["window"] == 7
        assert "preprocess" in kwargs
        training_only = raw[raw.ds < raw.ds.max() - pd.Timedelta(weeks=4)]
        prepared = kwargs["preprocess"](training_only)
        assert prepared.ds.max() == training_only.ds.max()
        return []
    monkeypatch.setattr(module, "walk_forward_backtest", capture)
    p = object.__new__(module.TrainingPipeline)
    p.correct_demand = lambda panel: (panel, {})
    cfg = module.TrainConfig(uuid.uuid4(), "fashion", 4)
    assert p.backtest(panel(), [candidate], cfg) == {"configured": []}


def test_missing_markdown_inputs_never_produce_invented_economics():
    from sanket_ml.industry.fashion import FashionOrchestrator
    static = pd.DataFrame({"unique_id": ["A"], "unit_price": [100.], "unit_cost": [50.], "safety_stock": [10]})
    with pytest.raises(ValueError, match="on_hand|elasticity|demand"):
        FashionOrchestrator._recommend_markdowns(static, horizon_weeks=4)


def test_lightgbm_published_boosters_fit_all_history_after_early_stopping(monkeypatch):
    from types import SimpleNamespace

    from sanket_ml.models.gradient_boost import lightgbm_forecaster as module
    sizes = []
    def fit(params, data, **kw):
        sizes.append(len(data.data))
        return SimpleNamespace(best_iteration=2)
    monkeypatch.setattr(module.lgb, "train", fit)
    module.LightGBMForecaster(num_boost_round=3, early_stopping_rounds=1).fit(panel())
    assert sizes[-1] == 3 * 79


def test_required_model_initialization_failure_is_not_silently_skipped(monkeypatch):
    import uuid
    from types import SimpleNamespace

    from sanket_ml.training import pipeline as module
    def fail(**kwargs):
        raise ValueError("missing dependency")
    monkeypatch.setattr(module, "registry_get", lambda name: SimpleNamespace(factory=fail, family="deep"))
    cfg = module.TrainConfig(uuid.uuid4(), "fashion", 4, model_names=["broken"])
    with pytest.raises(RuntimeError, match="broken"):
        object.__new__(module.TrainingPipeline).init_models(cfg)


def test_required_model_prediction_failure_is_not_silently_skipped():
    from sanket_ml.training.pipeline import TrainingPipeline
    class Broken:
        name = "broken"
        def predict(self, **kw):
            raise ValueError("invalid output")
    with pytest.raises(RuntimeError, match="broken"):
        object.__new__(TrainingPipeline).fit_ensemble([Broken()], panel(), 4)


def test_training_unknown_week_coverage_is_rejected_before_fitting(monkeypatch, tmp_path):
    import uuid
    from contextlib import nullcontext
    from types import SimpleNamespace

    from sanket_ml.data.loader import TimeSeriesPanel
    from sanket_ml.training import pipeline as module
    raw = panel()
    raw.loc[0, "observed"] = 0
    tenant = uuid.uuid4()
    p = object.__new__(module.TrainingPipeline)
    p.settings = SimpleNamespace(artifact_root=tmp_path, censoring_enabled=False)
    p.init_models = lambda cfg: pytest.fail("Unknown coverage reached model initialization")
    p.load_panel = lambda cfg: (TimeSeriesPanel(raw, tenant, "fashion", "W-MON", raw.ds.min(), raw.ds.max()), pd.DataFrame())
    monkeypatch.setattr(module.mlflow, "start_run", lambda **kw: nullcontext())
    monkeypatch.setattr(module.mlflow, "log_params", lambda *a, **kw: None)
    with pytest.raises(ValueError, match="coverage"):
        p.run(module.TrainConfig(tenant, "fashion", 4))
