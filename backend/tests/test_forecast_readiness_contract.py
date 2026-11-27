from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

from app.routers.forecasts import forecast_confidence
from app.services import decision_builder
from app.services.decision_engine import DemandBand


async def test_readiness_scores_all_skus_before_paginating_and_uses_future_weeks(monkeypatch):
    ids = [uuid.uuid4() for _ in range(3)]
    captured = {}
    run = SimpleNamespace(id=uuid.uuid4())
    class Session:
        async def execute(self, query):
            return SimpleNamespace(fetchall=lambda: [SimpleNamespace(id=i, sku_code=str(i)) for i in ids])
    class Db:
        @asynccontextmanager
        async def session(self, tenant):
            yield Session()
    monkeypatch.setattr(decision_builder, "latest_completed_run", AsyncMock(return_value=run))
    async def bands(*args, **kwargs):
        captured.update(kwargs)
        return {i: DemandBand(p10=[1], p50=[2], p90=[3]) for i in ids}
    monkeypatch.setattr(decision_builder, "forecast_bands", bands)
    monkeypatch.setattr(decision_builder, "weekly_history", AsyncMock(return_value={}))
    scores = iter([20, 50, 80])
    monkeypatch.setattr(decision_builder, "confidence_for", lambda *args: (SimpleNamespace(score=next(scores), band="low", is_actionable=False, reasons=[], deductions=[]), None))
    monkeypatch.setattr("app.routers.forecasts.get_settings", lambda: SimpleNamespace(forecast_max_skus=1))
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=Db())))
    result = await forecast_confidence(request, uuid.uuid4(), SimpleNamespace(code="fashion"), limit=1)
    assert result["scored"] == 3
    assert result["portfolio_confidence"] == 50
    assert len(result["skus"]) == 1
    assert result["score_kind"] == "data_readiness"
    assert isinstance(captured["from_week"], date)


async def test_forecast_bands_applies_requested_week_cutoff_in_sql():
    captured = []
    class Session:
        async def execute(self, query):
            captured.append(str(query.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})))
            return SimpleNamespace(fetchall=lambda: [])
    await decision_builder.forecast_bands(Session(), uuid.uuid4(), uuid.uuid4(), from_week=date(2026, 10, 26))
    assert "forecast_results.forecast_date >= '2026-10-26'" in captured[0]


def test_readiness_limit_is_bounded_before_handler_execution():
    app = FastAPI()
    # Inspect the same parameter contract without auth/database dependencies.
    import inspect
    parameter = inspect.signature(forecast_confidence).parameters["limit"].default
    async def endpoint(limit: int = parameter):
        return limit
    app.get("/")(endpoint)
    with TestClient(app) as client:
        assert client.get("/?limit=-1").status_code == 422
        assert client.get("/?limit=1001").status_code == 422
        assert client.get("/?limit=1").status_code == 200
