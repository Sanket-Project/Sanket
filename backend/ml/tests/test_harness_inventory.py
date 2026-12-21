import pandas as pd
import pytest

from benchmarks.harness.inventory import InventoryScenario, score_inventory


def test_replenishment_charges_shortage_and_end_of_week_holding():
    rows = pd.DataFrame({"unique_id": "a", "origin": pd.Timestamp("2026-01-05"), "h": [1, 2, 3],
                         "observed": 1, "y": [4.0, 6.0, 3.0], "p50": [4.0, 5.0, 3.0],
                         "p90": [5.0, 7.0, 4.0]})
    scenario = InventoryScenario(holding_cost=1, stockout_cost=10, opening_stock=3)

    result = score_inventory(rows.sample(frac=1, random_state=1), scenario, horizon=3)

    assert result["sku_origin_windows"] == 1
    assert result["stockout_weeks"] == 1
    assert result["lost_units"] == pytest.approx(1)
    assert result["holding_unit_weeks"] == pytest.approx(2)
    assert result["holding_cost"] == pytest.approx(2)
    assert result["stockout_cost"] == pytest.approx(10)
    assert result["total_cost"] == pytest.approx(12)
    assert result["cost_per_sku_week"] == pytest.approx(4)
    assert result["fill_rate_pct"] == pytest.approx(100 * 12 / 13)


def test_pipeline_is_counted_in_position_and_opening_stock_resets_per_origin():
    one = pd.DataFrame({"unique_id": "a", "origin": pd.Timestamp("2026-01-05"), "h": [1, 2, 3, 4],
                        "observed": 1, "y": [0.0, 0.0, 1.0, 1.0], "p50": 1.0, "p90": 1.0})
    both = pd.concat([one, one.assign(origin=pd.Timestamp("2026-02-02"))])
    scenario = InventoryScenario(holding_cost=1, stockout_cost=10, opening_stock=2, lead_time_weeks=2)

    result = score_inventory(both, scenario, horizon=4)

    assert result["lost_units"] == 0
    assert result["sku_origin_windows"] == 2
    assert result["holding_unit_weeks"] == pytest.approx(14)


@pytest.mark.parametrize(("kwargs", "message"), [
    ({"lead_time_weeks": 0}, "lead time"),
    ({"holding_cost": -1}, "holding cost"),
    ({"stockout_cost": float("inf")}, "stockout cost"),
    ({"opening_stock": -3}, "opening stock"),
])
def test_replenishment_requires_valid_assumptions(kwargs, message):
    with pytest.raises(ValueError, match=message):
        InventoryScenario(**({"holding_cost": 1, "stockout_cost": 10} | kwargs))
