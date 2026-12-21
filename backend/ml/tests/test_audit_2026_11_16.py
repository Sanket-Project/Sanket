"""Regressions from the 2026-11-16 ML audit.

* Agro and Hardware had no signal weights, so their trend score was always 0
  and a hybrid scenario silently equalled its baseline.
* The Agro and Hardware planners sized safety stock and orders from made-up
  demand (50 / 40 units) and treated the safety-stock setting as stock on hand.
* "Cannot forecast" blamed short history when the workspace had no SKUs at all.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import pandas as pd
import pytest

from sanket_ml.data.loader import TimeSeriesPanel
from sanket_ml.fusion.trend_scorer import SignalRecord, TrendScorer
from sanket_ml.industry.agrocenter import AgroOrchestrator
from sanket_ml.industry.hardware import HardwareOrchestrator
from sanket_ml.inference.zero_shot import _no_eligible_message

NOW = datetime(2026, 11, 16, tzinfo=UTC)


def _signals(industry: str) -> list[SignalRecord]:
    return [
        SignalRecord("gtrends", "search_interest", "k", industry, 0.8, 0.9, NOW),
        SignalRecord("fred", "economic_indicator", "e", industry, 0.6, 0.9, NOW),
    ]


@pytest.mark.parametrize("industry", ["agrocenter", "hardware"])
def test_industries_without_a_weight_table_still_score_their_signals(industry):
    trend = TrendScorer().score(industry, _signals(industry))
    # No table for the industry: every signal kind present counts equally.
    assert trend.score == pytest.approx(0.7)
    assert sum(c["score_contribution"] for c in trend.contributions) == pytest.approx(trend.score)


def test_configured_industry_weights_are_unchanged():
    trend = TrendScorer().score("fashion", _signals("fashion"))
    assert trend.score == pytest.approx((0.8 * 0.25 + 0.6 * 0.15) / 0.40)


ORCHESTRATORS = [AgroOrchestrator, HardwareOrchestrator]


def _replenish(cls, static, horizon_weeks=8):
    fn = getattr(cls, "_compute_seasonal_replenishment", None) or cls._compute_replenishment
    return fn(static, horizon_weeks)


@pytest.mark.parametrize("cls", ORCHESTRATORS)
def test_safety_stock_refuses_to_invent_demand(cls):
    static = pd.DataFrame({"unique_id": ["A"], "lead_time_days": [14], "safety_stock": [10]})
    with pytest.raises(ValueError, match="demand"):
        cls._compute_safety_stocks(static, 0.95)


@pytest.mark.parametrize("cls", ORCHESTRATORS)
def test_safety_stock_skips_skus_without_real_demand_or_lead_time(cls):
    static = pd.DataFrame({
        "unique_id": ["A", "B", "C"],
        "mean_demand": [80.0, None, 80.0],
        "std_demand": [20.0, None, 20.0],
        "lead_time_days": [14, 14, None],
    })
    out = cls._compute_safety_stocks(static, 0.95)
    assert out["sku_id"].tolist() == ["A"]


@pytest.mark.parametrize("cls", ORCHESTRATORS)
def test_replenishment_needs_real_stock_on_hand(cls):
    static = pd.DataFrame({
        "unique_id": ["A"], "mean_demand": [80.0], "lead_time_days": [14],
        "safety_stock": [10], "moq": [1],
    })
    with pytest.raises(ValueError, match="on_hand"):
        _replenish(cls, static)


@pytest.mark.parametrize("cls", ORCHESTRATORS)
def test_run_sizes_safety_stock_from_sales_history_and_says_why_orders_are_missing(cls):
    weeks = pd.date_range("2026-01-05", periods=12, freq="W-MON")
    data = pd.DataFrame({"unique_id": "A", "ds": weeks, "y": [10.0, 30.0] * 6})
    panel = TimeSeriesPanel(data=data, tenant_id=uuid.uuid4(), industry="x", freq="W",
                            start=weeks[0], end=weeks[-1])
    static = pd.DataFrame({
        "unique_id": ["A", "NEVER_SOLD"], "lead_time_days": [28, 28],
        "safety_stock": [5, 5], "moq": [1, 1],
    })
    orchestrator = object.__new__(cls)
    orchestrator.pipeline = SimpleNamespace(
        run=lambda cfg: "trained", load_panel=lambda cfg: (panel, static))
    result = orchestrator.run(uuid.uuid4())

    plan = result.safety_stock_plan
    assert plan["sku_id"].tolist() == ["A"]  # the never-sold SKU gets no invented number
    # weekly mean 20 over a 4-week lead time = 80 units, plus the buffer.
    row = plan.iloc[0]
    assert row["reorder_point"] - row["recommended_safety_stock"] == 80
    assert "on_hand" in result.replenishment_reason


def test_no_active_skus_is_not_reported_as_short_history():
    empty = pd.DataFrame({"unique_id": [], "ds": pd.to_datetime([]), "y": []})
    panel = TimeSeriesPanel(data=empty, tenant_id=uuid.uuid4(), industry="fashion", freq="W",
                            start=pd.Timestamp("2025-01-06"), end=pd.Timestamp("2026-11-16"))
    message = _no_eligible_message(panel, 8)
    assert "no active SKUs" in message
    assert "fewer than" not in message
