from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

from app.models.enums import IndustryCode, ProductStatus


class ProductCreate(BaseModel):
    external_id: str | None = None
    name: str = Field(min_length=1, max_length=500)
    brand: str | None = None
    category: str = Field(min_length=1, max_length=200)
    subcategory: str | None = None
    status: ProductStatus = ProductStatus.active
    attributes: dict[str, Any] = Field(default_factory=dict)


class ProductUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=500)
    brand: str | None = None
    category: str | None = None
    subcategory: str | None = None
    status: ProductStatus | None = None
    attributes: dict[str, Any] | None = None


class ProductOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    tenant_id: uuid.UUID
    industry: IndustryCode
    external_id: str | None
    name: str
    brand: str | None
    category: str
    subcategory: str | None
    status: ProductStatus
    attributes: dict[str, Any]
    created_at: datetime
    updated_at: datetime


class SkuCreate(BaseModel):
    external_id: str | None = None
    gtin: str | None = None
    sku_code: str = Field(min_length=1, max_length=200)
    description: str | None = None
    unit_cost: Decimal | None = Field(None, ge=0)
    unit_price: Decimal | None = Field(None, ge=0)
    # None = the workspace currency (tenants.settings.currency), else USD. Never
    # silently USD for a workspace that has said it trades in something else.
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    lead_time_days: int | None = Field(None, ge=0)
    moq: int = Field(default=1, ge=1)
    safety_stock: int = Field(default=0, ge=0)
    reorder_point: int = Field(default=0, ge=0)
    attributes: dict[str, Any] = Field(default_factory=dict)


class SkuBulkRow(SkuCreate):
    """One imported row: the SKU plus the product it belongs to, by code or id."""

    product: str = Field(min_length=1)
    is_active: bool = True


class SkuBulkCreate(BaseModel):
    # Raw rows, validated one by one so a bad row fails alone, not the whole batch.
    rows: list[dict[str, Any]] = Field(min_length=1, max_length=500)


class SkuBulkError(BaseModel):
    index: int
    sku_code: str | None
    reason: str


class SkuBulkResult(BaseModel):
    created: int
    skipped: int
    failed: int
    errors: list[SkuBulkError]


class SkuUpdate(BaseModel):
    description: str | None = None
    unit_cost: Decimal | None = Field(None, ge=0)
    unit_price: Decimal | None = Field(None, ge=0)
    lead_time_days: int | None = Field(None, ge=0)
    moq: int | None = Field(None, ge=1)
    safety_stock: int | None = Field(None, ge=0)
    reorder_point: int | None = Field(None, ge=0)
    attributes: dict[str, Any] | None = None
    is_active: bool | None = None


class SkuOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    tenant_id: uuid.UUID
    product_id: uuid.UUID
    industry: IndustryCode
    sku_code: str
    external_id: str | None
    gtin: str | None
    description: str | None
    unit_cost: Decimal | None
    unit_price: Decimal | None
    currency: str
    lead_time_days: int | None
    moq: int
    # Inventory planning params are operator-configured, not part of imported sales
    # data — null means "not yet set" (rendered as "—") rather than a fabricated value.
    safety_stock: int | None
    reorder_point: int | None
    attributes: dict[str, Any]
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ProductBulkDelete(BaseModel):
    product_ids: list[str] = Field(min_length=1)


class SkuBulkDelete(BaseModel):
    sku_ids: list[str] = Field(min_length=1)


class CatalogSearchSku(BaseModel):
    id: uuid.UUID
    sku_code: str
    product_id: uuid.UUID
    product_name: str
    is_active: bool


class CatalogSearchProduct(BaseModel):
    id: uuid.UUID
    name: str
    external_id: str | None
    category: str
    sku_count: int


class CatalogSearchOut(BaseModel):
    """Quick actions search (GET /products/search): matching SKUs and products, tenant- and industry-scoped."""

    skus: list[CatalogSearchSku]
    products: list[CatalogSearchProduct]


# ── Organize: move SKUs out of "Imported items" into styles ──────────────────
class OrganizeGroupIn(BaseModel):
    product_id: uuid.UUID | None = None
    name: str | None = Field(None, max_length=500)
    category: str | None = Field(None, max_length=200)
    brand: str | None = Field(None, max_length=200)
    sku_ids: list[uuid.UUID] = Field(min_length=1, max_length=5000)


class OrganizeRequest(BaseModel):
    groups: list[OrganizeGroupIn] = Field(min_length=1, max_length=500)


class OrganizeSkuOut(BaseModel):
    id: uuid.UUID
    sku_code: str
    color: str | None
    size: str | None
    description: str | None


class OrganizeSuggestionOut(BaseModel):
    key: str
    name: str
    category: str | None
    brand: str | None
    skus: list[OrganizeSkuOut]


class OrganizeSuggestionsOut(BaseModel):
    ungrouped_count: int
    groups: list[OrganizeSuggestionOut]
    leftovers: list[OrganizeSkuOut]


class OrganizeSummaryOut(BaseModel):
    ungrouped_count: int


class OrganizeResultOut(BaseModel):
    styles_created: int
    skus_moved: int
