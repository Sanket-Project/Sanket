import pandas as pd
import pytest

from benchmarks.harness.inventory import InventoryScenario
from benchmarks.harness.models import Adapter, build
from benchmarks.harness.run import evaluate, render


def panel(weeks=80, uids=("A", "B")):
    ds = pd.date_range("2025-01-06", periods=weeks, freq="W-MON")
    return pd.concat([pd.DataFrame({"unique_id": u, "ds": ds, "y": 10.0 + i, "observed": 1}) for i, u in enumerate(uids)])


def constant(value, name="c", min_history=1):
    def predict(train, horizon):
        return pd.concat([pd.DataFrame({"unique_id": u, "ds": pd.date_range(g.ds.max() + pd.Timedelta(weeks=1), periods=horizon, freq="W-MON"), "p50": value})
                          for u, g in train.groupby("unique_id")])
    return Adapter(name, predict, min_history)


def test_baselines_are_exact_on_flat_demand():
    p = panel()
    adapters = build(["last_value", "ma4", "ma13", "seasonal_naive"], settings=None)
    result = evaluate(p, adapters, [p.ds.iloc[60]], 13)
    for name in adapters:
        assert result["models"][name]["full"]["wape"] == pytest.approx(0.0)
    assert set(result["models"]["ma4"]["by_horizon"]) == {"1", "2-4", "5-8", "9-13"}
    assert result["models"]["ma4"]["by_horizon"]["2-4"]["points"] == 6
    assert result["models"]["ma4"]["fva_vs_seasonal_naive"] == pytest.approx(0.0)


def test_shared_scoring_uses_the_intersection():
    p = pd.concat([panel(uids=("A",)), panel(weeks=20, uids=("NEW",)).assign(ds=lambda d: d.ds + pd.Timedelta(weeks=60))])
    result = evaluate(p, {"wide": constant(10.0, "wide"), "narrow": constant(10.0, "narrow", min_history=52)}, [p.ds.max() - pd.Timedelta(weeks=3)], 4)
    assert result["models"]["wide"]["full"]["series"] == 2
    assert result["models"]["narrow"]["full"]["series"] == 1
    assert result["models"]["wide"]["shared"]["series"] == 1 == result["models"]["narrow"]["shared"]["series"]
    assert result["models"]["narrow"]["omitted"] == {"insufficient_history": 1}
    assert result["shared_points"] == 4


def test_failing_model_is_reported_not_hidden():
    def boom(train, horizon):
        raise RuntimeError("no weights")
    p = panel()
    result = evaluate(p, {"ok": constant(10.0), "bad": Adapter("bad", boom, 1)}, [p.ds.iloc[60]], 4)
    assert result["models"]["bad"] == {"status": "failed", "error": "RuntimeError: no weights"}
    assert result["models"]["ok"]["status"] == "ok"


def test_misdated_forecast_is_rejected():
    def shifted(train, horizon):
        return constant(10.0).predict(train, horizon).assign(ds=lambda d: d.ds + pd.Timedelta(days=1))
    p = panel()
    with pytest.raises(ValueError, match="forecast dates"):
        evaluate(p, {"bad": Adapter("bad", shifted, 1)}, [p.ds.iloc[60]], 4)


def test_crossed_or_negative_quantiles_are_rejected():
    def crossed(train, horizon):
        return constant(10.0).predict(train, horizon).assign(p10=12.0, p90=11.0)
    p = panel()
    with pytest.raises(ValueError, match="quantile"):
        evaluate(p, {"bad": Adapter("bad", crossed, 1)}, [p.ds.iloc[60]], 4)


def test_segments_come_from_training_history():
    p = panel()
    result = evaluate(p, {"c": constant(10.0)}, [p.ds.iloc[60]], 4)
    assert set(result["models"]["c"]["by_segment"]) == {"velocity", "sb_class", "history"}
    assert result["models"]["c"]["by_segment"]["history"]["26-104w"]["series"] == 2


def test_inventory_costs_use_the_paired_complete_observed_windows():
    p = panel(uids=("A", "B"))
    origin = p.ds.iloc[60]
    p.loc[(p["unique_id"] == "B") & (p["ds"] == origin), "observed"] = 0

    def probabilistic(point, high):
        def predict(train, horizon):
            assert train["ds"].max() < origin
            return constant(point).predict(train, horizon).assign(p10=0.0, p90=high)

        return Adapter(str(point), predict)

    scenario = InventoryScenario(holding_cost=1, stockout_cost=5, lead_time_weeks=1, opening_stock=10)
    adapters = {"covered": probabilistic(10.0, 10.0), "low": probabilistic(3.0, 4.0), "point": constant(10.0)}
    result = evaluate(p, adapters, [origin], 4, inventory_scenario=scenario)
    result["provenance"] = {"dataset": "test", "protocol": "short", "split": "validation", "git_sha": "0" * 40,
                            "git_dirty": False, "command": "test",
                            "dataset_lock": {"series": 2, "weeks": 80, "sha256": "0" * 64, "note": "fixture"}}

    good, low, point = result["models"].values()
    assert good["inventory"]["sku_origin_windows"] == low["inventory"]["sku_origin_windows"] == 1
    assert good["inventory"]["excluded_windows"] == 1
    assert good["inventory"]["total_cost"] < low["inventory"]["total_cost"]
    assert point["inventory"]["status"] == "requires_p90"
    report = render(result)
    assert "Pinball P10" in report
    assert "Pinball P90" in report
    assert "At or below P90" in report
    assert "observed sales" in report
    assert "holding cost" in report.lower()
