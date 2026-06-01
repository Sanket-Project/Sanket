from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Optional

from pydantic import BaseModel, Field

from app.models.enums import IndustryCode, ProductStatus


class ProductCreate(BaseModel):
    external_id: Optional[str] = None
    name: str = Field(min_length=1, max_length=500)
    brand: Optional[str] = None
    category: str = Field(min_length=1, max_length=200)
    subcategory: Optional[str] = None
    status: ProductStatus = ProductStatus.active
    attributes: dict[str, Any] = Field(default_factory=dict)


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=500)
    brand: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    status: Optional[ProductStatus] = None
    attributes: Optional[dict[str, Any]] = None


class ProductOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    tenant_id: uuid.UUID
    industry: IndustryCode
    external_id: Optional[str]
    name: str
    brand: Optional[str]
    category: str
    subcategory: Optional[str]
    status: ProductStatus
    attributes: dict[str, Any]
    created_at: datetime
    updated_at: datetime


class SkuCreate(BaseModel):
    external_id: Optional[str] = None
    gtin: Optional[str] = None
    sku_code: str = Field(min_length=1, max_length=200)
    description: Optional[str] = None
    unit_cost: Optional[Decimal] = Field(None, ge=0)
    unit_price: Optional[Decimal] = Field(None, ge=0)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    lead_time_days: Optional[int] = Field(None, ge=0)
    moq: int = Field(default=1, ge=1)
    safety_stock: int = Field(default=0, ge=0)
    reorder_point: int = Field(default=0, ge=0)
    attributes: dict[str, Any] = Field(default_factory=dict)


class SkuUpdate(BaseModel):
    description: Optional[str] = None
    unit_cost: Optional[Decimal] = Field(None, ge=0)
    unit_price: Optional[Decimal] = Field(None, ge=0)
    lead_time_days: Optional[int] = Field(None, ge=0)
    moq: Optional[int] = Field(None, ge=1)
    safety_stock: Optional[int] = Field(None, ge=0)
    reorder_point: Optional[int] = Field(None, ge=0)
    attributes: Optional[dict[str, Any]] = None
    is_active: Optional[bool] = None


class SkuOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    tenant_id: uuid.UUID
    product_id: uuid.UUID
    industry: IndustryCode
    sku_code: str
    external_id: Optional[str]
    gtin: Optional[str]
    description: Optional[str]
    unit_cost: Optional[Decimal]
    unit_price: Optional[Decimal]
    currency: str
    lead_time_days: Optional[int]
    moq: int
    safety_stock: int
    reorder_point: int
    attributes: dict[str, Any]
    is_active: bool
    created_at: datetime
    updated_at: datetime
