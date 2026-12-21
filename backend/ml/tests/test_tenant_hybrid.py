import numpy as np
import pandas as pd
import pytest

from sanket_ml.training.tenant_hybrid import fit_hybrid, point_in_time_features, split_origins


def test_covariates_only_use_plans_and_festivals_published_by_the_origin():
    origin = pd.Timestamp("2026-10-26")
    week = pd.Timestamp("2026-11-02")
    grid = pd.DataFrame({"unique_id": ["A"], "ds": [week]})
    plans = pd.DataFrame({"unique_id": ["A", "A"], "ds": [week, week],
                          "known_at": ["2026-10-24", "2026-10-27"], "discount_depth": [.1, .9],
                          "region": ["TN", "TN"]})
    events = pd.DataFrame({"date": ["2026-11-05", "2026-11-05", "2026-11-05"],
                           "known_at": ["2026-10-20", "2026-10-27", "2026-10-20"],
                           "region": ["IN", "TN", "MH"], "event": ["diwali", "wedding", "eid"]})

    features = point_in_time_features(grid, origin, plans, events)

    assert features.loc[0, "discount_depth"] == pytest.approx(.1)
    assert features.loc[0, "diwali"] == 1
    assert features.loc[0, "wedding"] == 0
    assert features.loc[0, "eid"] == 0


def test_origin_splits_reserve_later_nonoverlapping_calibration_and_evaluation():
    weeks = pd.date_range("2025-01-06", periods=52, freq="W-MON")
    train, calibration, validation = split_origins(weeks, horizon=4, min_history=8)

    assert train[-1] + pd.Timedelta(weeks=4) <= calibration[0]
    assert calibration[-1] + pd.Timedelta(weeks=4) <= validation[0]
    assert validation[-1] + pd.Timedelta(weeks=3) <= weeks[-1]


def test_residual_and_conformal_pipeline_uses_later_disjoint_observed_rows():
    def phase(first, rng_seed):
        rng = np.random.default_rng(rng_seed)
        sku = np.repeat(np.arange(50).astype(str), 4)
        step = np.tile(np.arange(1, 5), 50)
        origin = pd.Timestamp(first)
        ds = origin + pd.to_timedelta(step - 1, unit="W")
        sales = 20 + rng.integers(-3, 4, len(step))
        return pd.DataFrame({"unique_id": sku, "origin": origin, "ds": ds, "h": step, "y": sales,
                             "p10": 6.0, "p50": 9.0, "p90": 12.0, "tier": "A", "observed": 1})

    train = phase("2026-01-05", 1)
    calibration = phase("2026-02-02", 2)
    validation = phase("2026-03-02", 3)
    result = fit_hybrid(train, calibration, validation, horizon=4)

    assert result.metrics["calibration_rows"] == 200
    assert result.metrics["hybrid"]["coverage"] >= 0.8
    assert result.metrics["hybrid"]["pinball"] < result.metrics["base"]["pinball"]
    assert result.metrics["hybrid"]["inventory_cost"] < result.metrics["base"]["inventory_cost"]
    assert result.promotable is False
    two_origins = pd.concat([validation, phase("2026-03-30", 4)], ignore_index=True)
    assert fit_hybrid(train, calibration, two_origins, horizon=4).promotable is True
    with pytest.raises(ValueError, match="disjoint"):
        fit_hybrid(train, train, validation, horizon=4)


def test_long_tail_keeps_native_quantiles_and_sparse_calibration_stays_explicit():
    origin = pd.Timestamp("2026-01-05")
    row = pd.DataFrame({"unique_id": ["slow"], "origin": [origin], "ds": [origin], "h": [1],
                        "y": [4.0], "p10": [0.0], "p50": [2.0], "p90": [8.0], "tier": ["C"], "observed": [1]})
    calibration = row.assign(origin=origin + pd.Timedelta(weeks=1), ds=origin + pd.Timedelta(weeks=1))
    validation = row.assign(origin=origin + pd.Timedelta(weeks=2), ds=origin + pd.Timedelta(weeks=2))

    result = fit_hybrid(row, calibration, validation, horizon=1)

    assert result.metrics["calibration_status"] == "insufficient_data"
    assert result.promotable is False
    pd.testing.assert_frame_equal(result.apply(validation), validation)


def test_tenant_pipeline_routes_by_training_economics_and_uses_cohort_for_cold_start():
    from sanket_ml.config import MLSettings
    from sanket_ml.training.tenant_pipeline import forecast_candidates, select_routes

    origin = pd.Timestamp("2026-03-02")
    dates = pd.date_range(end=origin - pd.Timedelta(weeks=1), periods=9, freq="W-MON")
    names = ["A", "B", "C", "D", "NEW"]
    history = pd.DataFrame([
        {"unique_id": uid, "ds": week, "y": 8., "observed": 1, "revenue": float(100 - i)}
        for i, uid in enumerate(names[:-1]) for week in dates
    ])
    plans = pd.DataFrame({"unique_id": names, "ds": origin, "known_at": dates[-1], "category": "apparel"})
    calls = {}

    def predict(name, contexts, horizon, known):
        calls[name] = (contexts, known)
        center = 8. if name == "timestral209" else 2.
        return tuple(np.full((len(contexts), horizon), value) for value in (center - 1, center, center + 1))

    candidates = forecast_candidates(history, origin, 2, MLSettings(), predict, plans=plans,
                                      allowed_skus=names, models=("chronos2", "timestral28", "timestral209"))
    assert len(calls["timestral28"][0]["NEW"]) == 8
    assert np.all(calls["timestral28"][0]["NEW"] == 8.0)
    assert calls["timestral28"][1]["NEW"].shape[-1] == 10
    assert "NEW" not in calls["timestral209"][0]
    scored = candidates.assign(y=8.0, observed=1)
    routes = select_routes(scored, horizon=2)
    assert routes[("A", "apparel")] == "timestral209"


def test_tenant_artifacts_require_passing_evidence(tmp_path):
    from datetime import date
    from uuid import uuid4

    from sanket_ml.config import MLSettings
    from sanket_ml.inference.tenant_artifact import publish_tenant_hybrid
    from sanket_ml.training.tenant_hybrid import HybridFit
    from sanket_ml.training.tenant_pipeline import TenantHybrid

    tenant = uuid4()
    settings = MLSettings(artifact_root=tmp_path, artifact_signing_key="test-key" * 5)
    artifact = TenantHybrid(HybridFit({}, {}, {"calibration_status": "held_out_empirical"}), {}, 4,
                            date(2026, 3, 2), None, None, ("chronos2",), settings.chronos_revision)
    with pytest.raises(ValueError, match="promotion"):
        publish_tenant_hybrid(settings, tenant, "fashion", artifact)

