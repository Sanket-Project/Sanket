from __future__ import annotations

import uuid
from dataclasses import dataclass

import pandas as pd
import structlog

from sanket_ml.optimization.markdown import MarkdownOptimizer, MarkdownSkuInputs
from sanket_ml.training.pipeline import TrainConfig, TrainingPipeline, TrainResult

log = structlog.get_logger(__name__)


@dataclass
class FashionOrchestratorResult:
    train_result: TrainResult
    size_curves: pd.DataFrame
    markdown_recommendations: pd.DataFrame
    markdown_reason: str | None = None


class FashionOrchestrator:
    """End-to-end orchestration for the fashion vertical:
       train → size-curve analysis → markdown optimization → uplift on promos."""

    def __init__(self) -> None:
        self.pipeline = TrainingPipeline()

    def run(
        self,
        tenant_id: uuid.UUID,
        horizon_weeks: int = 26,
    ) -> FashionOrchestratorResult:
        log.info("fashion.orchestrate.start", tenant=str(tenant_id))
        cfg = TrainConfig(
            tenant_id=tenant_id,
            industry="fashion",
            horizon_weeks=horizon_weeks,
        )
        train_result = self.pipeline.run(cfg)

        # Size-curve analysis from static metadata + history
        panel, static = self.pipeline.load_panel(cfg)
        size_curves = self._compute_size_curves(panel.data, static)
        markdown_reason = None
        try:
            markdowns = self._recommend_markdowns(static, horizon_weeks)
        except ValueError as exc:
            markdowns = pd.DataFrame()
            markdown_reason = str(exc)
            log.warning("fashion.markdown.unavailable", reason=markdown_reason)

        return FashionOrchestratorResult(
            train_result=train_result,
            size_curves=size_curves,
            markdown_recommendations=markdowns,
            markdown_reason=markdown_reason,
        )

    @staticmethod
    def _compute_size_curves(panel: pd.DataFrame, static: pd.DataFrame) -> pd.DataFrame:
        if static.empty or "attributes" not in static.columns:
            return pd.DataFrame()
        static = static.copy()
        static["size"] = static["attributes"].apply(
            lambda a: a.get("size") if isinstance(a, dict) else None
        )
        joined = panel.merge(
            static[["unique_id", "size", "product_id"]], on="unique_id", how="left"
        )
        agg = (
            joined.groupby(["product_id", "size"], dropna=False)["y"]
            .sum()
            .reset_index()
            .rename(columns={"y": "units"})
        )
        totals = agg.groupby("product_id")["units"].transform("sum")
        agg["share_pct"] = (agg["units"] / totals.replace(0, 1) * 100).round(2)
        return agg.sort_values(["product_id", "units"], ascending=[True, False])

    @staticmethod
    def _recommend_markdowns(static: pd.DataFrame, horizon_weeks: int) -> pd.DataFrame:
        required = {"unique_id", "unit_price", "unit_cost", "on_hand", "salvage_value", "price_elasticity", "base_demand_weekly"}
        if static.empty:
            return pd.DataFrame()
        missing = required - set(static.columns)
        if missing or static[list(required)].isna().any().any():
            raise ValueError("Markdown planning requires actual on_hand, demand, elasticity, prices and salvage value; missing: " + ", ".join(sorted(missing)))
        optimizer = MarkdownOptimizer()
        rows: list[dict] = []
        for _, sku in static.iterrows():
            if pd.isna(sku.get("unit_price")) or sku["unit_price"] is None:
                continue
            try:
                plan = optimizer.optimize(
                    MarkdownSkuInputs(
                        sku_id=sku["unique_id"],
                        on_hand=int(sku["on_hand"]),
                        unit_cost=float(sku["unit_cost"]),
                        full_price=float(sku["unit_price"]),
                        salvage_value=float(sku["salvage_value"]),
                        price_elasticity=float(sku["price_elasticity"]),
                        base_demand_weekly=float(sku["base_demand_weekly"]),
                    ),
                    horizon_weeks=horizon_weeks,
                )
                rows.append({
                    "sku_id": sku["unique_id"],
                    "weekly_discount_pct": plan.weekly_discount_pct,
                    "expected_revenue": plan.expected_revenue,
                    "expected_leftover_units": plan.expected_leftover_units,
                })
            except Exception as exc:
                log.warning("fashion.markdown.failed", sku=sku["unique_id"], error=str(exc))
        return pd.DataFrame(rows)
