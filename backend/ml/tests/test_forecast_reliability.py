"""Forecasts must not fail because history ends before last week (2026-12-01).

SANKET Dev Tenant's sales ended on Tuesday 27 Oct 2026. Every refresh on 1 Dec
was rejected ("Sales history does not reach the requested forecast origin")
after Chronos had already forecast 1,119 SKUs, and the last bucket held two days
of sales treated as a full week. Hybrid failed for the same reason and could do
nothing for SKUs without history. See
docs/superpowers/specs/2026-12-01-forecast-reliability-design.md.
"""

from __future__ import annotations

import uuid
from contextlib import contextmanager
from datetime import date

import numpy as np
import pandas as pd
import pytest

from sanket_ml.data import loader as loader_module
from sanket_ml.data.loader import HistoricalSalesLoader, TimeSeriesPanel, trim_partial_last_week
from sanket_ml.inference import zero_shot as zs_module
from sanket_ml.inference.zero_shot import ZeroShotForecaster

THIS_WEEK = date(2026, 11, 30)


def _panel(series, *, counts=None, active=None, last_monday="2026-10-19"):
    frames = []
    for uid, values in series.items():
        ds = pd.date_range(end=pd.Timestamp(last_monday), periods=len(values), freq="W-MON")
        frames.append(pd.DataFrame({"unique_id": uid, "ds": ds, "y": np.asarray(values, float)}))
    df = (pd.concat(frames, ignore_index=True) if frames
          else pd.DataFrame({"unique_id": [], "ds": pd.to_datetime([]), "y": []}))
    counts = counts if counts is not None else {u: len(v) for u, v in series.items()}
    return TimeSeriesPanel(
        data=df, tenant_id=uuid.uuid4(), industry="fashion", freq="W",
        start=pd.Timestamp("2025-01-06"), end=pd.Timestamp(THIS_WEEK),
        observation_counts=counts,
        active_sku_ids=tuple(active if active is not None else series),
        last_week=pd.Timestamp(last_monday) if frames else None,
    )


def _forecaster(monkeypatch, panel, *, metadata=None, seen=None):
    fc = ZeroShotForecaster()
    loads: list[dict] = []

    def load(**kw):
        loads.append(kw)
        return panel

    monkeypatch.setattr(fc.loader, "load", load)
    monkeypatch.setattr(fc.loader, "load_comparable_groups",
                        lambda tenant_id, industry: metadata if metadata is not None else pd.DataFrame(
                            columns=["unique_id", "product_id", "category"]))
    monkeypatch.setattr(zs_module, "current_week_start", lambda: THIS_WEEK)

    def fake_chronos(context_arrays, horizon):
        if seen is not None:
            seen["horizon"] = horizon
            seen["context"] = dict(context_arrays)
        # Step t of the model output is worth t, so a test can see which steps were kept.
        steps = np.tile(np.arange(horizon, dtype=float), (len(context_arrays), 1))
        levels = np.array([float(np.mean(v)) for v in context_arrays.values()])[:, None]
        return levels + steps - 1, levels + steps, levels + steps + 1

    monkeypatch.setattr(fc, "_chronos_predict", fake_chronos)
    fc.loads = loads
    return fc


# ── Gap between the end of history and this week ───────────────────────────
def test_forecast_starts_this_week_when_history_ended_weeks_ago(monkeypatch):
    seen: dict = {}
    panel = _panel({"A": [10.0] * 12}, last_monday="2026-10-19")
    res = _forecaster(monkeypatch, panel, seen=seen).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=3)

    # History covers weeks up to 19 Oct; 26 Oct … 23 Nov are bridged (5 weeks).
    assert res.history_end == date(2026, 10, 26)
    assert res.first_forecast_week == THIS_WEEK
    assert res.bridged_weeks == 5
    assert seen["horizon"] == 3 + 5
    assert [pd.Timestamp(d).date().isoformat() for d in res.forecast.ds] == [
        "2026-11-30", "2026-12-07", "2026-12-14"]
    # The kept steps are the ones after the bridge, not the first three.
    assert res.forecast.p50.tolist() == [15.0, 16.0, 17.0]
    assert res.lineage["bridged_weeks"] == 5


def test_history_that_reaches_last_week_is_not_bridged(monkeypatch):
    seen: dict = {}
    panel = _panel({"A": [10.0] * 12}, last_monday="2026-11-23")
    res = _forecaster(monkeypatch, panel, seen=seen).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=2)

    assert res.bridged_weeks == 0
    assert seen["horizon"] == 2
    assert res.first_forecast_week == THIS_WEEK
    assert res.forecast.p50.tolist() == [10.0, 11.0]


def test_history_older_than_the_bridge_limit_fails_with_the_last_sales_week(monkeypatch):
    panel = _panel({"A": [10.0] * 12}, last_monday="2026-04-06")
    fc = _forecaster(monkeypatch, panel)
    monkeypatch.setattr(fc.settings, "max_history_gap_weeks", 26)
    with pytest.raises(ValueError, match=r"ends with the week of 06 Apr 2026.*33 weeks since.*at most 26"):
        fc.forecast(tenant_id=panel.tenant_id, industry="fashion", horizon=2)


def test_a_backtest_bridges_to_its_own_cutoff(monkeypatch):
    panel = _panel({"A": [10.0] * 12}, last_monday="2026-08-10")
    res = _forecaster(monkeypatch, panel).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=2, history_end=date(2026, 8, 31))

    assert res.first_forecast_week == date(2026, 8, 31)
    assert res.bridged_weeks == 2


# ── A last week that holds only part of a week of sales ─────────────────────
def _coverage(weeks, days, last_days):
    return pd.DataFrame({"ds": pd.to_datetime(weeks), "days": days,
                         "last_day": pd.to_datetime(last_days)})


def test_trim_drops_a_last_week_the_export_cut_short():
    weeks = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]
    df = pd.DataFrame({"unique_id": ["A"] * 4, "ds": pd.to_datetime(weeks), "y": [10.0, 11.0, 9.0, 2.0]})
    # The feed's last sale is Tuesday 27 Oct: two days of a seven-day week.
    cov = _coverage(weeks, [7, 7, 7, 2], ["2026-10-11", "2026-10-18", "2026-10-25", "2026-10-27"])

    trimmed, dropped = trim_partial_last_week(df, cov)

    assert dropped == pd.Timestamp("2026-10-26")
    assert trimmed["ds"].max() == pd.Timestamp("2026-10-19")
    assert trimmed["y"].tolist() == [10.0, 11.0, 9.0]


def test_trim_keeps_a_last_week_that_was_only_quiet():
    weeks = ["2026-10-05", "2026-10-12", "2026-10-19"]
    df = pd.DataFrame({"unique_id": ["A"] * 3, "ds": pd.to_datetime(weeks), "y": [10.0, 11.0, 4.0]})
    full = ["2026-10-11", "2026-10-18"]
    # Review 2026-12-01: a festival closure or a slow week has few selling
    # days but the feed runs through Sunday — that is real demand, kept.
    assert trim_partial_last_week(df, _coverage(weeks, [7, 7, 2], full + ["2026-10-25"]))[1] is None
    # One closed day in a seven-day shop, export ending Saturday: not "clearly" short.
    assert trim_partial_last_week(df, _coverage(weeks, [7, 7, 6], full + ["2026-10-24"]))[1] is None
    # A shop closed on Sundays sells six days every week.
    assert trim_partial_last_week(df, _coverage(weeks, [6, 6, 6], ["2026-10-10", "2026-10-17", "2026-10-24"]))[1] is None
    # Weekly totals dated Monday carry one day per week: never partial.
    assert trim_partial_last_week(df, _coverage(weeks, [1, 1, 1], weeks))[1] is None
    # A single week has nothing to compare against.
    assert trim_partial_last_week(df.iloc[:1], _coverage(weeks[:1], [2], ["2026-10-06"]))[1] is None


class _Rows:
    def __init__(self, rows):
        self._rows = rows

    def __iter__(self):
        return iter(self._rows)


class _Conn:
    def execute(self, statement, params=None):
        return _Rows([("A",)] if "FROM skus" in str(statement) else [])


class _Engine:
    @contextmanager
    def begin(self):
        yield _Conn()


def test_loader_leaves_out_a_partial_last_week(monkeypatch):
    weeks = pd.to_datetime(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"])
    sales = pd.DataFrame({"unique_id": ["A"] * 4, "ds": weeks, "y": [10.0, 11.0, 9.0, 2.0]})
    days = pd.DataFrame({"ds": weeks, "days": [7, 7, 7, 2],
                         "last_day": pd.to_datetime(["2026-10-11", "2026-10-18", "2026-10-25", "2026-10-27"])})

    def read_sql(query, conn, params=None):
        return days.copy() if "DISTINCT" in str(query) else sales.copy()

    monkeypatch.setattr(loader_module.pd, "read_sql", read_sql)
    loader = HistoricalSalesLoader.__new__(HistoricalSalesLoader)
    loader._settings = ZeroShotForecaster().settings
    loader._engine = _Engine()

    panel = loader.load(uuid.uuid4(), "fashion", end=THIS_WEEK, min_observations=1)

    assert panel.last_week == pd.Timestamp("2026-10-19")
    assert panel.observation_counts == {"A": 3}
    assert panel.dropped_partial_week == pd.Timestamp("2026-10-26")


# ── Hybrid: SKUs the standard forecast cannot cover ─────────────────────────
def _meta(rows):
    return pd.DataFrame(rows, columns=["unique_id", "product_id", "category"])


def test_short_history_skus_are_forecast_and_labelled_in_hybrid_mode(monkeypatch):
    panel = _panel({"A": [10.0] * 12, "S": [4.0] * 3}, active=["A", "S"])
    fc = _forecaster(monkeypatch, panel)
    res = fc.forecast(tenant_id=panel.tenant_id, industry="fashion", horizon=2, estimate_missing=True)

    assert fc.loads[0]["min_observations"] == 1
    assert set(res.forecast.unique_id) == {"A", "S"}
    assert res.omitted == []
    assert res.estimated == [{"sku_id": "S", "basis": "short_history", "observations": 3}]


def test_standard_mode_still_needs_eight_weeks(monkeypatch):
    panel = _panel({"A": [10.0] * 12}, counts={"A": 12, "S": 3}, active=["A", "S"])
    fc = _forecaster(monkeypatch, panel)
    res = fc.forecast(tenant_id=panel.tenant_id, industry="fashion", horizon=2)

    assert fc.loads[0]["min_observations"] == 8
    assert res.estimated == []
    assert res.omitted == [{"sku_id": "S", "reason": "insufficient_history", "observations": 3}]


def test_unsold_sku_is_estimated_from_similar_items_in_its_product(monkeypatch):
    panel = _panel({"P1": [10.0] * 12, "P2": [20.0] * 12, "P3": [30.0] * 12, "Q1": [100.0] * 12},
                   active=["P1", "P2", "P3", "Q1", "NEW"], last_monday="2026-11-23")
    meta = _meta([("P1", "prod-1", "Sarees"), ("P2", "prod-1", "Sarees"), ("P3", "prod-1", "Sarees"),
                  ("Q1", "prod-2", "Sarees"), ("NEW", "prod-1", "Sarees")])
    res = _forecaster(monkeypatch, panel, metadata=meta).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=2, estimate_missing=True)

    new = [i for i, u in enumerate(res.forecast.unique_id) if u == "NEW"]
    # Median of the three same-product peers (10, 20, 30), never the 100 outlier.
    assert res.forecast.p50[new].tolist() == [20.0, 21.0]
    assert np.all(res.forecast.p10[new] <= res.forecast.p50[new])
    assert np.all(res.forecast.p90[new] >= res.forecast.p50[new])
    assert {"sku_id": "NEW", "basis": "comparable_skus", "observations": 0,
            "peer_scope": "product", "peer_count": 3} in res.estimated
    assert res.omitted == []


def test_unsold_sku_falls_back_to_category_then_catalogue(monkeypatch):
    panel = _panel({"P1": [10.0] * 12, "C1": [20.0] * 12, "C2": [30.0] * 12, "X1": [40.0] * 12},
                   active=["P1", "C1", "C2", "X1", "NEW", "LONE"], last_monday="2026-11-23")
    meta = _meta([("P1", "prod-1", "Sarees"), ("C1", "prod-2", "Sarees"), ("C2", "prod-3", "Sarees"),
                  ("X1", "prod-4", "Kurtis"), ("NEW", "prod-1", "Sarees"), ("LONE", "prod-9", "Bags")])
    res = _forecaster(monkeypatch, panel, metadata=meta).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=1, estimate_missing=True)

    by_sku = {e["sku_id"]: e for e in res.estimated}
    assert (by_sku["NEW"]["peer_scope"], by_sku["NEW"]["peer_count"]) == ("category", 3)
    assert (by_sku["LONE"]["peer_scope"], by_sku["LONE"]["peer_count"]) == ("catalogue", 4)


def test_unsold_sku_without_enough_similar_items_stays_omitted(monkeypatch):
    panel = _panel({"P1": [10.0] * 12, "P2": [20.0] * 12}, active=["P1", "P2", "NEW"], last_monday="2026-11-23")
    res = _forecaster(monkeypatch, panel, metadata=_meta([("NEW", "prod-1", "Sarees")])).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=1, estimate_missing=True)

    assert "NEW" not in res.forecast.unique_id
    assert res.omitted == [{"sku_id": "NEW", "reason": "no_sales_history", "observations": 0}]


def test_hybrid_with_no_sales_anywhere_explains_that_signals_cannot_give_units(monkeypatch):
    panel = _panel({}, counts={}, active=["NEW"])
    with pytest.raises(ValueError, match=r"no sales history.*direction.*not how many units"):
        _forecaster(monkeypatch, panel).forecast(
            tenant_id=panel.tenant_id, industry="fashion", horizon=2, estimate_missing=True)


def test_the_catch_all_import_product_is_not_called_the_same_product(monkeypatch):
    """Imported SKUs without a real product all hang off "Imported items"
    (external_id __imported__); being in it says nothing about similarity."""
    panel = _panel({"A": [10.0] * 12, "B": [20.0] * 12, "C": [30.0] * 12},
                   active=["A", "B", "C", "NEW"], last_monday="2026-11-23")
    meta = pd.DataFrame(
        [(u, "catch-all", "Imported", "__imported__") for u in ("A", "B", "C", "NEW")],
        columns=["unique_id", "product_id", "category", "product_external_id"])
    res = _forecaster(monkeypatch, panel, metadata=meta).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=1, estimate_missing=True)

    new = next(e for e in res.estimated if e["sku_id"] == "NEW")
    assert (new["peer_scope"], new["peer_count"]) == ("catalogue", 3)


def test_comparable_estimates_scale_to_a_large_catalogue():
    """Review 2026-12-01: per-target scans and re-stacking were quadratic
    (8,000 forecasts × 4,000 unsold took ~70 s, past the 120 s ML timeout
    once Chronos runs too). Each peer group is now computed once."""
    import time

    from sanket_ml.inference.comparables import estimate_from_comparables

    rng = np.random.default_rng(1)
    forecasts = {f"F{i}": (np.full(12, 1.0), rng.random(12) + 1, np.full(12, 3.0)) for i in range(2000)}
    targets = [f"N{i}" for i in range(2000)]
    rows = [(f"F{i}", f"prod-{i % 50}", f"cat-{i % 5}", None) for i in range(2000)]
    rows += [(f"N{i}", f"prod-{i % 60}", f"cat-{i % 6}", None) for i in range(2000)]
    meta = pd.DataFrame(rows, columns=["unique_id", "product_id", "category", "product_external_id"])

    started = time.perf_counter()
    out = estimate_from_comparables(targets=targets, forecasts=forecasts, metadata=meta, min_peers=3)
    elapsed = time.perf_counter() - started

    assert len(out) == 2000
    assert {e.peer_scope for e in out.values()} == {"product", "category", "catalogue"}
    assert elapsed < 1.5, f"took {elapsed:.1f}s"


def test_a_bridged_forecast_estimates_unsold_skus_on_the_same_weeks(monkeypatch):
    """Bridge and comparables together: the estimate covers this week onward,
    like its peers, not the bridged weeks."""
    panel = _panel({"P1": [10.0] * 12, "P2": [20.0] * 12, "P3": [30.0] * 12},
                   active=["P1", "P2", "P3", "NEW"], last_monday="2026-10-19")
    res = _forecaster(monkeypatch, panel).forecast(
        tenant_id=panel.tenant_id, industry="fashion", horizon=2, estimate_missing=True)

    assert res.bridged_weeks == 5
    new = [i for i, u in enumerate(res.forecast.unique_id) if u == "NEW"]
    assert [pd.Timestamp(res.forecast.ds[i]).date() for i in new] == [THIS_WEEK, date(2026, 12, 7)]
    # Peers kept steps 5 and 6 after the bridge: median of (15, 25, 35) and (16, 26, 36).
    assert res.forecast.p50[new].tolist() == [25.0, 26.0]
