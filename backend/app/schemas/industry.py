from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel

from app.models.enums import IndustryCode, SignalType


class IndustryOut(BaseModel):
    model_config = {"from_attributes": True}

    code: IndustryCode
    display_name: str
    default_horizon_weeks: int
    granularity_dimensions: list[str]
    required_signal_types: list[SignalType]
    sku_attribute_schema: dict[str, Any]
    forecast_models: list[str]
    optimization_models: list[str]
    audit_level: str


class IndustryProfileOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    tenant_id: uuid.UUID
    industry: IndustryCode
    custom_horizon_weeks: Optional[int]
    custom_signal_types: list[SignalType]
    model_overrides: dict[str, Any]
    feature_flags: dict[str, Any]
    created_at: datetime
    updated_at: datetime
