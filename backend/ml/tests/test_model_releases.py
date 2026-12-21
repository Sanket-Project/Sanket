from datetime import date, timedelta
from uuid import uuid4

import pandas as pd
import pytest

from sanket_ml.config import MLSettings
from sanket_ml.inference.tenant_artifact import load_tenant_hybrid, publish_tenant_hybrid
from sanket_ml.training.tenant_hybrid import HybridFit
from sanket_ml.training.tenant_pipeline import TenantHybrid


def _metrics():
    bounds = {"rows": 64, "coverage": .8, "pinball": 1., "inventory_cost": 14.,
              "inventory_windows": 16, "holding_cost": 64., "stockout_cost": 832.}
    return {
        "fit_rows": 36, "calibration_rows": 32, "calibration_status": "held_out_empirical",
        "adjusted_base": bounds, "adjusted_hybrid": bounds.copy(), "evaluation_origin_count": 2,
        "evaluation_sku_count": 8,
        "origins": {"fit": ["2026-01-05"], "calibration": ["2026-02-02"],
                    "evaluation": ["2026-03-02", "2026-03-30"]},
    }


@pytest.fixture
def release(tmp_path):
    settings = MLSettings(artifact_root=tmp_path, artifact_signing_key="test-key" * 5,
                          tenant_hybrid_enabled=True, chronos_preload_on_startup=False)
    artifact = TenantHybrid(HybridFit({}, {}, _metrics(), True), {}, 4, date(2026, 4, 20),
                            None, None, ("chronos2",), settings.chronos_revision)
    return settings, uuid4(), artifact


def test_publication_requires_an_explicit_version_to_serve(release):
    settings, tenant, artifact = release
    location = publish_tenant_hybrid(settings, tenant, "fashion", artifact)
    origin = date(2026, 4, 27)

    assert load_tenant_hybrid(settings, tenant, "fashion", origin, 4) is None
    assert load_tenant_hybrid(settings, tenant, "fashion", origin, 4, version=location.name).horizon == 4
    with pytest.raises(ValueError, match="missing"):
        load_tenant_hybrid(settings, uuid4(), "fashion", origin, 4, version=location.name)
    with pytest.raises(ValueError, match="missing"):
        load_tenant_hybrid(settings, tenant, "electronics", origin, 4, version=location.name)
    with pytest.raises(ValueError, match="horizon or origin"):
        load_tenant_hybrid(settings, tenant, "fashion", origin + timedelta(weeks=10), 4, version=location.name)
    with pytest.raises(ValueError, match="horizon or origin"):
        load_tenant_hybrid(settings, tenant, "fashion", origin, 5, version=location.name)
    (location / "tenant_hybrid.joblib").write_bytes(b"untrusted")
    with pytest.raises(ValueError, match="digest"):
        load_tenant_hybrid(settings, tenant, "fashion", origin, 4, version=location.name)


def test_a_passing_flag_does_not_override_failed_evidence(release):
    settings, tenant, artifact = release
    artifact.fit.metrics["adjusted_hybrid"]["pinball"] = 2
    with pytest.raises(ValueError, match="promotion"):
        publish_tenant_hybrid(settings, tenant, "fashion", artifact)


def test_candidate_declaring_timestral_cannot_serve_with_feature_disabled(release):
    settings, tenant, artifact = release
    artifact.models = ("chronos2", "timestral209")
    enabled = settings.model_copy(update={"tenant_hybrid_timestral_enabled": True})
    location = publish_tenant_hybrid(enabled, tenant, "fashion", artifact)
    with pytest.raises(ValueError, match="Timestral"):
        load_tenant_hybrid(settings, tenant, "fashion", date(2026, 4, 27), 4, version=location.name)


def test_serving_falls_back_when_a_routed_checkpoint_fails(monkeypatch, release):
    from sanket_ml.inference import tenant_forecast

    settings, tenant, artifact = release
    origin = date(2026, 4, 27)
    panel = type("Panel", (), {"data": pd.DataFrame({"y": [1]}), "active_sku_ids": ("A",),
                               "last_week": pd.Timestamp(artifact.trained_through)})()
    monkeypatch.setattr(tenant_forecast, "load_tenant_hybrid", lambda *args, **kwargs: artifact)
    monkeypatch.setattr(tenant_forecast, "HistoricalSalesLoader", lambda _: type("Loader", (), {
        "load": lambda *args, **kwargs: panel,
    })())
    base = pd.DataFrame({"y": [1]})
    base.attrs["candidate_failures"] = {"timestral209": "RuntimeError"}
    monkeypatch.setattr(tenant_forecast, "forecast_candidates", lambda *args, **kwargs: base)
    assert tenant_forecast.tenant_hybrid_forecast(settings, tenant, "fashion", origin, 4,
                                                  version="active") is None


def test_reporting_exposes_only_matched_cohort_and_safe_fields(release):
    from sanket_ml.training.release_evidence import release_evidence

    _, _, artifact = release
    artifact.fit.metrics["private_detail"] = "fixture@example.test"
    artifact.fit.metrics["adjusted_hybrid"]["sku_ids"] = ["private-sku"]
    report = release_evidence(artifact)

    assert report["promotable"] is True
    assert report["cohort_size"] == 8
    assert report["baseline"]["rows"] == report["calibrated"]["rows"] == 64
    assert report["calibrated"]["holding_cost"] == 64
    assert report["windows"]["evaluation"] == ["2026-03-02", "2026-03-30"]
    assert all(item["passed"] for item in report["gate"])
    assert "private" not in str(report)


def test_internal_candidate_verification_uses_service_token(release, monkeypatch):
    from fastapi.testclient import TestClient

    from sanket_ml.inference import api

    settings, tenant, artifact = release
    settings = settings.model_copy(update={"service_token": "local-release-fixture", "require_auth": False})
    location = publish_tenant_hybrid(settings, tenant, "fashion", artifact)
    monkeypatch.setattr(api, "get_ml_settings", lambda: settings)
    monkeypatch.setattr(api, "current_week_start", lambda: date(2026, 4, 27))
    client = TestClient(api.create_app())
    payload = {"tenant_id": str(tenant), "industry": "fashion", "version": location.name, "horizon_weeks": 4}
    endpoint = "/internal/releases/verify"

    assert client.post(endpoint, json=payload).status_code == 401
    headers = {"Authorization": "Bearer local-release-fixture"}
    response = client.post(endpoint, json=payload, headers=headers)
    assert response.status_code == 200
    assert response.json()["report"]["promotable"] is True
    assert client.post(endpoint, json={**payload, "tenant_id": str(uuid4())}, headers=headers).status_code == 409


def test_readiness_detects_a_failed_preload_without_breaking_liveness(release, monkeypatch):
    from fastapi.testclient import TestClient

    from sanket_ml.inference import api

    settings, _, _ = release
    settings = settings.model_copy(update={"require_auth": False, "chronos_preload_on_startup": True})
    monkeypatch.setattr(api, "get_ml_settings", lambda: settings)

    def unavailable(_):
        raise RuntimeError("checkpoint unavailable")

    monkeypatch.setattr(api, "get_chronos_pipeline", unavailable)
    with TestClient(api.create_app()) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/ready").status_code == 503
    monkeypatch.setattr(api, "get_chronos_pipeline", lambda _: object())
    with TestClient(api.create_app()) as client:
        assert client.get("/ready").status_code == 200


@pytest.mark.asyncio
async def test_release_worker_does_not_recompute_a_stale_attempt(monkeypatch):
    from sanket_ml.inference import release_worker

    job, tenant = uuid4(), uuid4()
    seen = []

    def claim(engine, job_id, tenant_id, attempt):
        seen.append((engine, job_id, tenant_id, attempt))
        return None

    monkeypatch.setattr(release_worker, "_claim", claim)
    await release_worker.run_model_release({"engine": "engine"}, str(job), str(tenant), 2)
    assert seen == [("engine", job, tenant, 2)]


@pytest.mark.asyncio
async def test_release_worker_finishes_with_only_safe_failure_information(monkeypatch):
    from sanket_ml.inference import release_worker

    job, tenant = uuid4(), uuid4()
    seen = []

    async def compute(*args):
        raise RuntimeError("customer content must never reach release metadata")

    monkeypatch.setattr(release_worker, "_claim", lambda *args: {"industry": "fashion", "kind": "train", "horizon_weeks": 4})
    monkeypatch.setattr(release_worker, "_compute", compute)
    monkeypatch.setattr(release_worker, "_complete", lambda *args, **kwargs: seen.append((args, kwargs)))
    await release_worker.run_model_release({"engine": "engine"}, str(job), str(tenant), 1)
    assert len(seen) == 1
    assert seen[0][0] == ("engine", job, tenant, 1)
    assert seen[0][1] == {"error_code": "training_unavailable"}
