from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator

from app.models.enums import IndustryCode, SignalStatus, SignalType


class ExternalSignalCreate(BaseModel):
    signal_type: SignalType
    source_name: str = Field(min_length=1, max_length=200)
    source_url: Optional[str] = None
    effective_at: datetime
    expires_at: Optional[datetime] = None
    region: Optional[str] = None
    category_tags: list[str] = Field(default_factory=list)
    sku_tags: list[str] = Field(default_factory=list)
    raw_payload: dict[str, Any] = Field(default_factory=dict)
    processed_value: Optional[Decimal] = None
    sentiment_score: Optional[Decimal] = Field(None, ge=-1.0, le=1.0)
    impact_weight: Optional[Decimal] = Field(None, ge=0.0, le=1.0)

    @field_validator("expires_at")
    @classmethod
    def expires_after_effective(
        cls, v: Optional[datetime], info: Any
    ) -> Optional[datetime]:
        effective = info.data.get("effective_at")
        if v is not None and effective is not None and v <= effective:
            raise ValueError("expires_at must be after effective_at")
        return v


class ExternalSignalOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    tenant_id: uuid.UUID
    industry: IndustryCode
    signal_type: SignalType
    status: SignalStatus
    source_name: str
    source_url: Optional[str]
    effective_at: datetime
    expires_at: Optional[datetime]
    region: Optional[str]
    category_tags: list[str]
    sku_tags: list[str]
    processed_value: Optional[Decimal]
    sentiment_score: Optional[Decimal]
    impact_weight: Optional[Decimal]
    validated_by: Optional[uuid.UUID]
    validated_at: Optional[datetime]
    created_at: datetime
