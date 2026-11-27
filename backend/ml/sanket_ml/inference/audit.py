"""Bounded, in-memory forecasts for uploaded audit history."""
from __future__ import annotations

from datetime import date, timedelta
from uuid import UUID

import numpy as np
import pandas as pd
from pydantic import BaseModel, Field, model_validator

from sanket_ml.config import MLSettings
from sanket_ml.data.calendar import current_week_start
from sanket_ml.data.censoring import reconstruct_training_demand
from sanket_ml.inference.zero_shot import predict_chronos


class AuditHistoryRow(BaseModel):
    sku_id: str = Field(min_length=1, max_length=128)
    week: date
    units_sold: float = Field(ge=0, allow_inf_nan=False)
    in_stock_frac: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)


class AuditForecastRequest(BaseModel):
    tenant_id: UUID
    history: list[AuditHistoryRow] = Field(min_length=1, max_length=10_400)
    origins: list[date] = Field(min_length=1, max_length=8)
    horizon_weeks: int = Field(ge=1, le=26)

    @model_validator(mode="after")
    def validate_history(self):
        if self.origins != sorted(set(self.origins)) or any(d.weekday() for d in self.origins):
            raise ValueError("Audit origins must be unique Mondays in ascending order")
        if self.origins[-1] > current_week_start():
            raise ValueError("Audit origins cannot be after the current week")
        if any(row.week.weekday() or row.week >= self.origins[-1] for row in self.history):
            raise ValueError("Audit sales must be Mondays before the last origin")
        if len({row.sku_id for row in self.history}) > 100:
            raise ValueError("Audit supports at most 100 SKUs")
        if len({(row.sku_id, row.week) for row in self.history}) != len(self.history):
            raise ValueError("Audit history contains duplicate SKU-weeks")
        return self


def audit_forecasts(request: AuditForecastRequest, settings: MLSettings) -> dict:
    panel = pd.DataFrame([row.model_dump() for row in request.history]).rename(columns={
        "sku_id": "unique_id", "week": "ds", "units_sold": "y",
    })
    panel["ds"] = pd.to_datetime(panel["ds"])
    panel = panel.sort_values(["unique_id", "ds"])
    required = set(panel["unique_id"])
    settings = settings.model_copy(update={"zero_shot_cross_learning": False})
    forecasts = []
    for origin in request.origins:
        cutoff = pd.Timestamp(origin)
        train = reconstruct_training_demand(panel[panel["ds"] < cutoff], settings)
        contexts = {}
        for uid, group in train.groupby("unique_id", sort=True):
            last = cutoff - pd.Timedelta(weeks=1)
            if (len(group) >= settings.zero_shot_min_observations and group["ds"].iloc[-1] == last
                    and len(group) == 1 + (last - group["ds"].iloc[0]).days // 7):
                contexts[uid] = group["y"].to_numpy(dtype=np.float32)[-settings.zero_shot_default_context_weeks:]
        if contexts.keys() != required:
            raise ValueError(f"Audit needs contiguous sales history for every SKU before {origin.isoformat()}")
        p10, p50, p90 = predict_chronos(settings, contexts, request.horizon_weeks)
        if not np.isfinite([p10, p50, p90]).all():
            raise RuntimeError("Audit model returned nonfinite forecast quantiles")
        p50 = np.maximum(0.0, p50)
        p10 = np.clip(p10, 0.0, p50)
        p90 = np.maximum(p50, p90)
        for index, uid in enumerate(contexts):
            for step in range(request.horizon_weeks):
                forecasts.append({"origin": origin, "sku_id": uid, "forecast_date": origin + timedelta(weeks=step),
                                  "p10": float(p10[index, step]), "p50": float(p50[index, step]),
                                  "p90": float(p90[index, step])})
    return {"model": "chronos2", "forecasts": forecasts}
