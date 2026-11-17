"""Safety-stock and order planning shared by the Agro and Hardware verticals.

Every number here comes from the workspace's own data. A SKU with no sales
history, no lead time or no stock count gets no plan rather than one built on
a stand-in value.
"""

from __future__ import annotations

import pandas as pd
import structlog

from sanket_ml.optimization.replenishment import ReplenishmentInputs, ReplenishmentPlanner
from sanket_ml.optimization.safety_stock import SafetyStockInputs, SafetyStockOptimizer

log = structlog.get_logger(__name__)


def _require(static: pd.DataFrame, columns: set[str], purpose: str) -> None:
    missing = columns - set(static.columns)
    if missing:
        raise ValueError(
            f"{purpose} requires actual {', '.join(sorted(columns))}; missing: "
            + ", ".join(sorted(missing))
        )


def attach_demand_stats(static: pd.DataFrame, history: pd.DataFrame) -> pd.DataFrame:
    """Add each SKU's real ``mean_demand`` / ``std_demand`` from weekly sales.

    Both are monthly figures, the unit ``SafetyStockOptimizer`` works in
    (4 weeks: mean x 4, standard deviation x 2). SKUs with no history get NaN.
    """
    weekly = history.groupby("unique_id")["y"].agg(["mean", "std"])
    stats = pd.DataFrame({
        "unique_id": weekly.index.astype(str),
        "mean_demand": (weekly["mean"] * 4.0).to_numpy(),
        "std_demand": (weekly["std"] * 2.0).to_numpy(),
    })
    out = static.drop(columns=["mean_demand", "std_demand"], errors="ignore")
    return out.merge(stats, on="unique_id", how="left")


def safety_stock_plan(static: pd.DataFrame, service_level: float) -> pd.DataFrame:
    if static.empty:
        return pd.DataFrame()
    needed = ["mean_demand", "std_demand", "lead_time_days"]
    _require(static, set(needed), "Safety-stock sizing")
    optimizer = SafetyStockOptimizer()
    rows: list[dict] = []
    for _, sku in static.dropna(subset=needed).iterrows():
        result = optimizer.optimize(
            SafetyStockInputs(
                sku_id=sku["unique_id"],
                mean_demand=float(sku["mean_demand"]),
                std_demand=float(sku["std_demand"]),
                lead_time_days=int(sku["lead_time_days"]),
                service_level=service_level,
            )
        )
        rows.append({
            "sku_id": sku["unique_id"],
            "recommended_safety_stock": result.safety_stock,
            "reorder_point": result.reorder_point,
            "service_level": service_level,
        })
    log.info("planning.safety_stock.done", planned=len(rows), skipped=len(static) - len(rows))
    return pd.DataFrame(rows)


def replenishment_plan(static: pd.DataFrame, horizon_weeks: int) -> pd.DataFrame:
    if static.empty:
        return pd.DataFrame()
    needed = ["on_hand", "mean_demand", "lead_time_days"]
    _require(static, set(needed), "Replenishment planning")
    planner = ReplenishmentPlanner()
    rows: list[dict] = []
    for _, sku in static.dropna(subset=needed).iterrows():
        moq = sku.get("moq")
        result = planner.plan(
            ReplenishmentInputs(
                sku_id=sku["unique_id"],
                on_hand=int(sku["on_hand"]),
                inbound=0,
                mean_demand_weekly=float(sku["mean_demand"]) / 4,
                lead_time_weeks=max(1, int(sku["lead_time_days"] / 7)),
                horizon_weeks=horizon_weeks,
                moq=int(moq) if pd.notna(moq) else 1,
            )
        )
        rows.append({
            "sku_id": sku["unique_id"],
            "order_weeks": result.order_weeks,
            "order_quantities": result.order_quantities,
            "total_units": sum(result.order_quantities),
        })
    return pd.DataFrame(rows)
