from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.services import forecast_accuracy as accuracy

ORIGIN = date(2026, 10, 26)
SKU = uuid.uuid4()
RUN = accuracy._Run(uuid.uuid4(), datetime(2026, 10, 26, tzinfo=UTC), "zero_shot", "W-MON-UTC", ORIGIN)


def point(week=ORIGIN, forecast=12):
    return accuracy._Point(RUN, SKU, "model", week, 1, forecast, 20)


def test_baselines_use_only_history_available_at_forecast_origin():
    history = {(SKU, ORIGIN - timedelta(weeks=1)): 10,
               (SKU, ORIGIN - timedelta(weeks=52)): 15,
               (SKU, ORIGIN): 9999}
    result = accuracy.baseline_comparison([(point(), 15)], history)
    assert result["last_value"]["wape"] == pytest.approx(33.33)
    assert result["last_value"]["forecast_wape"] == 20
    assert result["last_value"]["wape_skill"] == pytest.approx(0.4)
    assert result["seasonal_naive"]["wape"] == 0
    assert result["seasonal_naive"]["wape_skill"] is None
    assert result["last_value"]["availability"] == "event_time_only"
    assert result["last_value"]["as_of_verified"] is False


def test_comparison_uses_identical_eligible_cohorts_for_rule_and_model():
    second = uuid.uuid4()
    missing = accuracy._Point(RUN, second, "model", ORIGIN, 0, 1000, 2000)
    result = accuracy.baseline_comparison([(point(), 15), (missing, 500)], {(SKU, ORIGIN - timedelta(weeks=1)): 10})
    assert result["last_value"]["n_obs"] == 1
    assert result["last_value"]["excluded_missing_history"] == 1
    assert result["last_value"]["forecast_wape"] == 20
    assert result["seasonal_naive"]["n_obs"] == 0
    assert result["seasonal_naive"]["wape"] is None


def test_seasonal_naive_long_horizon_recurses_from_pre_origin_history():
    week = ORIGIN + timedelta(weeks=60)
    # week-52 is after the origin and must never be read as baseline history.
    history = {(SKU, week - timedelta(weeks=52)): 999,
               (SKU, week - timedelta(weeks=104)): 8}
    result = accuracy.baseline_comparison([(point(week), 10)], history)
    assert result["seasonal_naive"]["wape"] == 20


def test_zero_actual_units_leave_wape_and_wape_skill_undefined():
    result = accuracy.baseline_comparison([(point(forecast=0), 0)], {(SKU, ORIGIN - timedelta(weeks=1)):10})
    assert result["last_value"]["wape"] is None
    assert result["last_value"]["forecast_wape"] is None
    assert result["last_value"]["wape_skill"] is None


def test_baseline_never_uses_sales_from_a_week_unfinished_when_the_run_was_generated():
    early = accuracy._Run(uuid.uuid4(),datetime(2026,10,25,tzinfo=UTC),"zero_shot","W-MON-UTC",ORIGIN)
    p = accuracy._Point(early,SKU,"model",ORIGIN,1,12,20)
    history = {(SKU,ORIGIN-timedelta(weeks=1)):999,(SKU,ORIGIN-timedelta(weeks=2)):8}
    result = accuracy.baseline_comparison([(p,10)],history)
    assert result["last_value"]["wape"] == 20


async def test_accuracy_reports_result_and_run_caps_explicitly(monkeypatch):
    monkeypatch.setattr(accuracy, "MAX_RUNS", 1)
    monkeypatch.setattr(accuracy, "MAX_RESULTS", 1)
    records = [SimpleNamespace(id=uuid.uuid4(), completed_at=RUN.completed_at,
        metrics={"mode": "zero_shot", "calendar": "W-MON-UTC", "history_end": ORIGIN.isoformat()}) for _ in range(2)]
    results = [SimpleNamespace(run_id=records[0].id, sku_id=SKU, forecast_date=ORIGIN,
        p10=1,p50=12,p90=20,model_name="model") for _ in range(2)]
    calls = []
    class Session:
        async def execute(self, query):
            calls.append(str(query))
            return SimpleNamespace(all=lambda: records if len(calls)==1 else results)
    monkeypatch.setattr(accuracy,"_actuals", AsyncMock(return_value=({(SKU,ORIGIN):15},datetime(2026,11,2,tzinfo=UTC))))
    monkeypatch.setattr(accuracy,"_sku_codes", AsyncMock(return_value={SKU:"A"}))
    monkeypatch.setattr(accuracy,"_baseline_history", AsyncMock(return_value={}))
    result = await accuracy.compute_accuracy(Session(), tenant_id=uuid.uuid4(),industry="fashion",now=datetime(2026,11,3,tzinfo=UTC))
    assert result["truncated"] is True
    assert result["scope"]["runs_truncated"] is True
    assert result["scope"]["results_truncated"] is True
    assert result["scope"]["results_considered"] == 1
    assert "ORDER BY forecast_runs.completed_at DESC, forecast_runs.id DESC" in calls[0]
    assert "ORDER BY" in calls[1]
    assert "baselines" in result["summary"]


async def test_missing_actual_is_not_invented_as_zero_when_another_sku_has_later_sales(monkeypatch):
    record = SimpleNamespace(id=RUN.id, completed_at=RUN.completed_at,
        metrics={"mode":"zero_shot","calendar":"W-MON-UTC","history_end":ORIGIN.isoformat()})
    fc = SimpleNamespace(run_id=RUN.id, sku_id=SKU, forecast_date=ORIGIN,p10=1,p50=12,p90=20,model_name="model")
    responses = iter([[record],[fc]])
    class Session:
        async def execute(self, query):
            return SimpleNamespace(all=lambda: next(responses))
    monkeypatch.setattr(accuracy,"_actuals",AsyncMock(return_value=({},datetime(2026,11,20,tzinfo=UTC))))
    monkeypatch.setattr(accuracy,"_baseline_history",AsyncMock(return_value={}))
    monkeypatch.setattr(accuracy,"_sku_codes",AsyncMock(return_value={SKU:"A"}))
    result = await accuracy.compute_accuracy(Session(),tenant_id=uuid.uuid4(),industry="fashion",now=datetime(2026,11,21,tzinfo=UTC))
    assert result["summary"]["points"] == 0
    assert result["excluded"]["missing_observation"] == 1
