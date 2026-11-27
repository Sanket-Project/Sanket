"""Replay a shared weekly purchasing policy on complete observed-sales windows."""
from __future__ import annotations

from dataclasses import dataclass
from math import isfinite

import numpy as np
import pandas as pd


@dataclass(frozen=True, slots=True)
class InventoryScenario:
    holding_cost: float
    stockout_cost: float
    lead_time_weeks: int = 1
    opening_stock: float = 0.0

    def __post_init__(self) -> None:
        if self.lead_time_weeks < 1:
            raise ValueError("lead time must be at least one week")
        for label, value in (("holding cost", self.holding_cost), ("stockout cost", self.stockout_cost),
                             ("opening stock", self.opening_stock)):
            if not isfinite(value) or value < 0:
                raise ValueError(f"{label} must be finite and nonnegative")
        if self.holding_cost == 0 and self.stockout_cost == 0:
            raise ValueError("at least one inventory cost must be positive")


def score_inventory(rows: pd.DataFrame, scenario: InventoryScenario, horizon: int) -> dict:
    """Score independent SKU-origin windows using the forecast frozen at each origin.

    Each review targets P50 for weeks before delivery plus P90 for the delivery
    week. This target is a purchasing rule using marginal quantiles. Receipts
    arrive before sales, shortages are lost, and holding cost is incurred on
    end-of-week stock. All windows start with the same stock and empty pipeline.
    """
    lead = scenario.lead_time_weeks
    if horizon <= lead:
        raise ValueError("inventory forecast horizon must exceed lead time")
    if "p90" not in rows:
        return {"status": "requires_p90"}

    keys = ["origin", "unique_id"]
    groups = rows.assign(recorded=rows["observed"].eq(1)).groupby(keys)["recorded"]
    complete = (groups.transform("sum") == horizon) & (groups.transform("size") == horizon)
    observed = rows.loc[complete].sort_values([*keys, "h"])
    windows = len(observed) // horizon
    counts = {"sku_origin_windows": windows, "excluded_windows": groups.ngroups - windows}
    if not windows:
        return {"status": "no_complete_observed_windows", **counts}

    demand, p50, p90 = (observed[c].to_numpy(dtype=float).reshape(windows, horizon) for c in ("y", "p50", "p90"))
    receipts = np.zeros_like(demand)
    in_transit = np.zeros(windows)
    on_hand = np.full(windows, scenario.opening_stock, dtype=float)
    holding_units = 0.0
    lost_units = 0.0
    stockout_weeks = 0
    for week in range(horizon):
        on_hand += receipts[:, week]
        in_transit -= receipts[:, week]
        delivery = week + lead
        if delivery < horizon:
            target = p50[:, week:delivery].sum(axis=1) + p90[:, delivery]
            order = np.maximum(0.0, np.ceil(target - on_hand - in_transit))
            receipts[:, delivery] = order
            in_transit += order

        sale = np.minimum(on_hand, demand[:, week])
        shortage = demand[:, week] - sale
        on_hand -= sale
        lost_units += float(shortage.sum())
        stockout_weeks += int(np.count_nonzero(shortage))
        holding_units += float(on_hand.sum())

    total_units = float(demand.sum())
    holding_cost = holding_units * scenario.holding_cost
    stockout_cost = lost_units * scenario.stockout_cost
    return {
        "status": "ok", **counts, "sku_weeks": len(observed), "observed_units": total_units,
        "lost_units": lost_units, "stockout_weeks": stockout_weeks, "holding_unit_weeks": holding_units,
        "fill_rate_pct": 100 * (total_units - lost_units) / total_units if total_units else None,
        "holding_cost": holding_cost, "stockout_cost": stockout_cost, "total_cost": holding_cost + stockout_cost,
        "cost_per_sku_week": (holding_cost + stockout_cost) / len(observed),
    }
