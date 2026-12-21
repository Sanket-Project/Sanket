"""ML /forecast contract: calendar, omissions and explicit backtests (F02, F08).

The model and the database are replaced with fakes; what is under test is the
API's routing and what it records — dates, the cutoff the model saw, and every
SKU it did not forecast.
"""

from __future__ import annotations

import asyncio
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import replace
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from sanket_ml.config import MLSettings
from sanket_ml.inference import api as api_module
from sanket_ml.inference.zero_shot import ZeroShotResult
from sanket_ml.models.base import ForecastQuantiles


class _FakeZeroShot:
    calls: list[dict] = []

    def __init__(self, settings):
        pass

    def forecast(self, **kw):
        _FakeZeroShot.calls.append(kw)
        ds = list(pd.date_range("2026-08-31", periods=kw["horizon"], freq="W-MON"))
        p = np.ones(len(ds), dtype="float32")
        return ZeroShotResult(
            forecast=ForecastQuantiles(
                unique_id=["A"] * len(ds), ds=ds, p10=p, p50=p * 2, p90=p * 3,
                model_name="chronos_zero_shot",
            ),
            source_model="chronos_zero_shot",
            context_source="database",
            n_series=1,
            used_observations=12,
            history_end=date(2026, 8, 31),
            first_forecast_week=date(2026, 8, 31),
            omitted=[{"sku_id": "C", "reason": "no_sales_history", "observations": 0}],
        )


class _FakeService:
    persisted: list[dict] = []
    active: set = set()
    guard_lock = threading.Lock()

    def __init__(self, settings):
        pass

    def persist_forecast(self, **kw):
        _FakeService.persisted.append(kw)
        return uuid.uuid4()

    @contextmanager
    def tenant_slot(self, tenant_id):
        from sanket_ml.inference.guard import TenantInferenceBusyError
        with self.guard_lock:
            if tenant_id in self.active:
                raise TenantInferenceBusyError()
            self.active.add(tenant_id)
        try:
            yield
        finally:
            self.active.remove(tenant_id)

    def find_refresh(self, tenant_id, refresh_id):
        return None

    def active_release_version(self, tenant_id, industry):
        return None


@pytest.fixture
def client(monkeypatch):
    _FakeZeroShot.calls.clear()
    _FakeService.persisted.clear()
    settings = MLSettings(require_auth=False, chronos_preload_on_startup=False)
    monkeypatch.setattr(api_module, "get_ml_settings", lambda: settings)
    monkeypatch.setattr(api_module, "ZeroShotForecaster", _FakeZeroShot)
    monkeypatch.setattr(api_module, "InferenceService", _FakeService)
    monkeypatch.setattr(api_module, "current_week_start", lambda: date(2026, 8, 31))
    return TestClient(api_module.create_app())


def _body(**extra):
    return {"tenant_id": str(uuid.uuid4()), "industry": "fashion", "horizon": 2, **extra}


def test_audit_forecasts_each_origin_without_using_later_sales_or_persisting(client, monkeypatch):
    calls = []

    def predict(_settings, context, horizon):
        calls.append(context["S1"].tolist())
        q = np.full((1, horizon), context["S1"][-1])
        return q, q, q

    monkeypatch.setattr("sanket_ml.inference.audit.predict_chronos", predict, raising=False)
    start = date(2026, 1, 5)
    dates = [(start + timedelta(weeks=i)).isoformat() for i in range(12)]
    result = client.post("/forecast/audit", json={
        "tenant_id": str(uuid.uuid4()), "origins": [dates[10], dates[11]], "horizon_weeks": 2,
        "history": [{"sku_id": "S1", "week": week, "units_sold": i} for i, week in enumerate(dates[:11])],
    })

    assert result.status_code == 200, result.text
    assert calls == [list(range(10)), list(range(11))]
    assert [(f["origin"], f["forecast_date"], f["p50"]) for f in result.json()["forecasts"]] == [
        (dates[10], dates[10], 9.0), (dates[10], dates[11], 9.0),
        (dates[11], dates[11], 10.0), (dates[11], "2026-03-30", 10.0),
    ]
    assert _FakeService.persisted == []


def test_audit_rejects_sales_on_or_after_its_last_origin(client):
    result = client.post("/forecast/audit", json={
        "tenant_id": str(uuid.uuid4()), "origins": ["2026-02-02"], "horizon_weeks": 2,
        "history": [{"sku_id": "S1", "week": "2026-02-02", "units_sold": 99}],
    })
    assert result.status_code == 422


def test_enabled_standard_route_persists_verified_hybrid_and_keeps_explicit_zero_shot(client, monkeypatch):
    original_settings = api_module.get_ml_settings()
    settings = original_settings.model_copy(update={"tenant_hybrid_enabled": True})
    monkeypatch.setattr(api_module, "get_ml_settings", lambda: settings)
    fake = _FakeZeroShot(settings)

    def forecast(_settings, tenant, industry, origin, horizon, *, version):
        return replace(fake.forecast(tenant_id=tenant, industry=industry, horizon=horizon),
                       source_model="trained", context_source="artifact",
                       lineage={"interval_validation": "held_out_empirical", "artifact_version": version})

    monkeypatch.setattr(api_module, "tenant_hybrid_forecast", forecast, raising=False)
    monkeypatch.setattr(_FakeService, "active_release_version", lambda *args: "selected-artifact")
    new_client = TestClient(api_module.create_app())
    result = new_client.post("/forecast", json=_body())
    assert result.status_code == 200
    assert result.json()["source"] == "trained"
    assert _FakeService.persisted[0]["run_metadata"]["validation_status"] == "validated_tenant_hybrid"
    assert _FakeService.persisted[0]["run_metadata"]["model_lineage"]["artifact_version"] == "selected-artifact"
    result = new_client.post("/forecast/zero-shot", json=_body())
    assert result.status_code == 200
    assert result.json()["source"] == "chronos_zero_shot"


def test_response_carries_calendar_cutoff_and_omissions(client):
    r = client.post("/forecast", json=_body(force_zero_shot=True))

    assert r.status_code == 200, r.text
    body = r.json()
    assert body["calendar"] == "W-MON-UTC"
    assert body["history_end"] == "2026-08-31"
    assert body["first_forecast_week"] == "2026-08-31"
    assert [row["forecast_date"] for row in body["rows"]] == ["2026-08-31", "2026-09-07"]
    assert body["omitted"] == [{"sku_id": "C", "reason": "no_sales_history", "observations": 0}]


def test_persisted_run_records_what_the_model_saw(client):
    client.post("/forecast", json=_body(force_zero_shot=True))

    meta = _FakeService.persisted[0]["run_metadata"]
    assert meta["calendar"] == "W-MON-UTC"
    assert meta["history_end"] == "2026-08-31"
    assert meta["mode"] == "zero_shot"
    assert meta["omitted_count"] == 1


def test_history_end_runs_an_explicit_backtest(client):
    r = client.post("/forecast", json=_body(history_end="2026-08-31"))

    assert r.status_code == 200, r.text
    assert _FakeZeroShot.calls[0]["history_end"] == date(2026, 8, 31)
    assert _FakeService.persisted[0]["run_metadata"]["mode"] == "backtest"


def test_history_end_that_is_not_a_monday_is_rejected(client):
    r = client.post("/forecast", json=_body(history_end="2026-08-30"))
    assert r.status_code == 422


def test_client_cannot_enable_unapproved_trained_artifacts(client, monkeypatch):
    def forbidden(*args):
        pytest.fail("Serving must not resolve unpromoted pickle artifacts")
    monkeypatch.setattr(api_module, "_resolve_artifact_dir", forbidden)
    response = client.post("/forecast", json=_body(force_zero_shot=False))
    assert response.status_code == 200, response.text
    assert response.json()["source"] == "chronos_zero_shot"


@pytest.mark.parametrize("path,option", [
    ("/forecast", "zero_shot_model"), ("/forecast/zero-shot", "model"),
])
def test_unsupported_timesfm_cannot_be_selected(client, path, option):
    response = client.post(path, json=_body(**{option: "timesfm"}))
    assert response.status_code == 422
    assert _FakeZeroShot.calls == []


@pytest.mark.parametrize("validation_status", [None, "validated_tenant_hybrid"])
def test_cached_unapproved_trained_refresh_is_not_replayed(client, monkeypatch, validation_status):
    response = client.post("/forecast", json=_body()).json()
    response["source"] = "trained"
    response["validation_status"] = validation_status
    monkeypatch.setattr(_FakeService, "find_refresh", lambda *args: response)
    result = client.post("/forecast", json=_body(refresh_id=str(uuid.uuid4())))
    assert result.status_code == 503


def test_completed_refresh_can_replay_the_signed_version_it_used(client, monkeypatch):
    response = client.post("/forecast", json=_body()).json()
    response |= {"source": "trained", "validation_status": "validated_tenant_hybrid",
                 "artifact_version": f"2026-08-24-{uuid.uuid4().hex}"}
    monkeypatch.setattr(_FakeService, "find_refresh", lambda *args: response)
    _FakeZeroShot.calls.clear()
    result = client.post("/forecast", json=_body(refresh_id=str(uuid.uuid4())))
    assert result.status_code == 200
    assert result.json()["source"] == "trained"
    assert _FakeZeroShot.calls == []


def test_invalid_model_output_is_rejected_before_persistence(client, monkeypatch):
    from dataclasses import replace
    original = _FakeZeroShot.forecast
    def invalid(self, **kw):
        result = original(self, **kw)
        return replace(result, forecast=replace(result.forecast, p50=np.full(kw["horizon"], np.nan)))
    monkeypatch.setattr(_FakeZeroShot, "forecast", invalid)
    result = client.post("/forecast", json=_body())
    assert result.status_code == 503
    assert _FakeService.persisted == []


def test_a_scenario_baseline_is_not_saved_as_a_normal_forecast(client):
    assert client.post("/forecast", json=_body(scenario_baseline=True)).status_code == 200
    assert _FakeService.persisted[-1]["run_metadata"]["mode"] == "hybrid"
    assert client.post("/forecast", json=_body()).status_code == 200
    assert _FakeService.persisted[-1]["run_metadata"]["mode"] == "zero_shot"


def test_live_forecast_cannot_publish_an_old_origin(client, monkeypatch):
    monkeypatch.setattr(api_module, "current_week_start", lambda: date(2026, 10, 26))
    response = client.post("/forecast", json=_body())
    assert response.status_code == 422
    assert _FakeService.persisted == []
    backtest = client.post("/forecast", json=_body(history_end="2026-08-31"))
    assert backtest.status_code == 200


@pytest.mark.parametrize("path", ["/forecast", "/forecast/zero-shot"])
def test_persistence_failure_is_an_error_not_a_synthetic_run(client, monkeypatch, path):
    def fail(self, **kw):
        raise RuntimeError("database write failed")
    monkeypatch.setattr(_FakeService, "persist_forecast", fail)
    response = client.post(path, json=_body(force_zero_shot=True))
    assert response.status_code == 503
    assert "persist" in response.json()["detail"].lower()


def test_guard_spans_both_forecast_endpoints_through_persistence(client, monkeypatch):
    entered = threading.Event()
    release = threading.Event()
    original = _FakeService.persist_forecast
    def hold(self, **kw):
        entered.set()
        assert release.wait(5)
        return original(self, **kw)
    monkeypatch.setattr(_FakeService, "persist_forecast", hold)
    body = _body(force_zero_shot=True)
    with ThreadPoolExecutor(max_workers=2) as executor:
        first = executor.submit(client.post, "/forecast", json=body)
        try:
            assert entered.wait(5)
            second = client.post("/forecast/zero-shot", json=body)
            assert second.status_code == 409
        finally:
            release.set()
        assert first.result().status_code == 200


def test_refresh_id_is_saved_with_run_metadata(client):
    refresh_id = str(uuid.uuid4())
    result = client.post("/forecast", json=_body(force_zero_shot=True, refresh_id=refresh_id))
    assert result.status_code == 200
    assert _FakeService.persisted[0]["run_metadata"]["refresh_id"] == refresh_id


def test_completed_refresh_is_returned_without_recomputing(client, monkeypatch):
    response = client.post("/forecast", json=_body(force_zero_shot=True)).json()
    _FakeZeroShot.calls.clear()
    monkeypatch.setattr(_FakeService, "find_refresh", lambda *args: response)
    replay = client.post("/forecast", json=_body(force_zero_shot=True, refresh_id=str(uuid.uuid4())))
    assert replay.status_code == 200
    assert replay.json() == response
    assert _FakeZeroShot.calls == []


def test_cancelled_caller_cannot_release_its_compute_thread_lock(client, monkeypatch):
    entered = threading.Event()
    release = threading.Event()
    finished = threading.Event()
    original = _FakeService.persist_forecast

    def hold(self, **kw):
        entered.set()
        assert release.wait(5)
        try:
            return original(self, **kw)
        finally:
            finished.set()

    monkeypatch.setattr(_FakeService, "persist_forecast", hold)
    body = _body(force_zero_shot=True)

    async def exercise():
        async with AsyncClient(transport=ASGITransport(app=client.app), base_url="http://test") as http:
            first = asyncio.create_task(http.post("/forecast", json=body))
            try:
                for _ in range(500):
                    if entered.is_set():
                        break
                    await asyncio.sleep(0.005)
                assert entered.is_set()
                first.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await first
                # The abandoned computation is still persisting and retains the
                # tenant lock even though its HTTP task has already gone away.
                second = await http.post("/forecast/zero-shot", json=body)
                assert second.status_code == 409
            finally:
                release.set()
                for _ in range(500):
                    if finished.is_set():
                        break
                    await asyncio.sleep(0.005)
                assert finished.is_set()

    asyncio.run(exercise())


# ── 2026-12-01: estimates are hybrid-only; bridging is reported ─────────────
def test_estimates_cannot_be_requested_for_a_planning_forecast(client):
    response = client.post("/forecast", json=_body(estimate_missing=True))
    assert response.status_code == 422
    assert _FakeZeroShot.calls == []


def test_standard_forecast_never_asks_for_estimates(client):
    assert client.post("/forecast", json=_body()).status_code == 200
    assert _FakeZeroShot.calls[-1]["estimate_missing"] is False


def test_hybrid_baseline_returns_estimates_and_the_bridge(client, monkeypatch):
    original = _FakeZeroShot.forecast

    def with_estimates(self, **kw):
        return replace(original(self, **kw), bridged_weeks=5, estimated=[
            {"sku_id": "S", "basis": "short_history", "observations": 3}])

    monkeypatch.setattr(_FakeZeroShot, "forecast", with_estimates)
    response = client.post("/forecast", json=_body(scenario_baseline=True, estimate_missing=True))

    assert response.status_code == 200, response.text
    assert _FakeZeroShot.calls[-1]["estimate_missing"] is True
    body = response.json()
    assert body["bridged_weeks"] == 5
    assert body["estimated"] == [{"sku_id": "S", "basis": "short_history", "observations": 3}]
    meta = _FakeService.persisted[-1]["run_metadata"]
    assert (meta["bridged_weeks"], meta["estimated_count"]) == (5, 1)


def test_estimates_are_never_part_of_a_backtest(client):
    """Review 2026-12-01: a backtest run is scored for accuracy; estimates must not be."""
    response = client.post("/forecast", json=_body(scenario_baseline=True, estimate_missing=True,
                                                   history_end="2026-08-31"))
    assert response.status_code == 422
    assert _FakeZeroShot.calls == []


def test_the_saved_run_names_which_skus_are_estimates(client, monkeypatch):
    original = _FakeZeroShot.forecast
    estimated = [{"sku_id": "S", "basis": "short_history", "observations": 3}]
    monkeypatch.setattr(_FakeZeroShot, "forecast",
                        lambda self, **kw: replace(original(self, **kw), estimated=estimated))
    assert client.post("/forecast", json=_body(scenario_baseline=True, estimate_missing=True)).status_code == 200
    assert _FakeService.persisted[-1]["run_metadata"]["estimated"] == estimated


def test_ready_recovers_when_lazy_load_succeeds(monkeypatch):
    from sanket_ml.inference import zero_shot

    settings = MLSettings(require_auth=False, chronos_preload_on_startup=True, device="cpu")
    monkeypatch.setattr(api_module, "get_ml_settings", lambda: settings)
    def unavailable(*args):
        raise RuntimeError("Unavailable")
    monkeypatch.setattr(api_module, "get_chronos_pipeline", unavailable)
    monkeypatch.setattr(zero_shot, "_CHRONOS_PIPELINE", None)
    monkeypatch.setattr(zero_shot, "_CHRONOS_CACHE_KEY", None)
    with TestClient(api_module.create_app()) as probe:
        assert probe.get("/ready").status_code == 503
        key = (settings.chronos_repo, settings.chronos_revision, "cpu", str(settings.hf_cache_dir))
        monkeypatch.setattr(zero_shot, "_CHRONOS_CACHE_KEY", key)
        monkeypatch.setattr(zero_shot, "_CHRONOS_PIPELINE", object())
        assert probe.get("/ready").status_code == 200
        assert probe.get("/health").json()["chronos_preloaded"] is True


def test_metrics_token_is_separate(monkeypatch):
    settings = MLSettings(require_auth=False, chronos_preload_on_startup=False, metrics_token="scrape")
    monkeypatch.setattr(api_module, "get_ml_settings", lambda: settings)
    with TestClient(api_module.create_app()) as probe:
        for header in ["", "Bearer wrong", "Basic scrape"]:
            assert probe.get("/metrics", headers={"Authorization": header}).status_code == 401
        response = probe.get("/metrics",headers={"Authorization":"Bearer scrape"})
        assert response.status_code == 200
        assert "sanket_ml_chronos_loaded" in response.text


def test_production_requires_metrics_token():
    with pytest.raises(ValueError,match="ML_METRICS_TOKEN"):
        MLSettings(_env_file=None, environment="production", metrics_token=None)
