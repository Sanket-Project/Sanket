from __future__ import annotations

import uuid
from dataclasses import dataclass

import pandas as pd
import structlog

from sanket_ml.industry._planning import (
    attach_demand_stats,
    replenishment_plan,
    safety_stock_plan,
)
from sanket_ml.training.pipeline import TrainConfig, TrainingPipeline, TrainResult

log = structlog.get_logger(__name__)


@dataclass
class HardwareOrchestratorResult:
    train_result: TrainResult
    safety_stock_plan: pd.DataFrame
    replenishment_plan: pd.DataFrame
    #: Why a plan is empty, when its inputs were not available.
    safety_stock_reason: str | None = None
    replenishment_reason: str | None = None


class HardwareOrchestrator:
    """End-to-end orchestration for the hardware & industrial-supply vertical:
       train → safety-stock sizing → lead-time-aware replenishment.

    Hardware demand is steadier than fashion but dominated by long, volatile
    supplier lead times, so safety-stock sizing and replenishment timing carry
    most of the value here.
    """

    def __init__(self) -> None:
        self.pipeline = TrainingPipeline()

    def run(
        self,
        tenant_id: uuid.UUID,
        horizon_weeks: int = 16,
        service_level: float = 0.95,
    ) -> HardwareOrchestratorResult:
        log.info("hardware.orchestrate.start", tenant=str(tenant_id))
        cfg = TrainConfig(
            tenant_id=tenant_id,
            industry="hardware",
            horizon_weeks=horizon_weeks,
        )
        train_result = self.pipeline.run(cfg)

        panel, static = self.pipeline.load_panel(cfg)
        static = attach_demand_stats(static, panel.data)
        result = HardwareOrchestratorResult(train_result, pd.DataFrame(), pd.DataFrame())
        try:
            result.safety_stock_plan = self._compute_safety_stocks(static, service_level)
        except ValueError as exc:
            result.safety_stock_reason = str(exc)
            log.warning("hardware.safety_stock.unavailable", reason=str(exc))
        try:
            result.replenishment_plan = self._compute_replenishment(static, horizon_weeks)
        except ValueError as exc:
            result.replenishment_reason = str(exc)
            log.warning("hardware.replenishment.unavailable", reason=str(exc))
        return result

    @staticmethod
    def _compute_safety_stocks(static: pd.DataFrame, service_level: float) -> pd.DataFrame:
        return safety_stock_plan(static, service_level)

    @staticmethod
    def _compute_replenishment(static: pd.DataFrame, horizon_weeks: int) -> pd.DataFrame:
        return replenishment_plan(static, horizon_weeks)
