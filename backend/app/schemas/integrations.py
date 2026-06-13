from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field

from app.models.enums import IndustryCode


class ShopifyConnectRequest(BaseModel):
    shop_domain: str = Field(..., description="e.g. my-store or my-store.myshopify.com")
    access_token: str = Field(..., min_length=10, description="Admin API access token")
    target_industry: IndustryCode = Field(
        ..., description="Industry that synced products/SKUs/sales land in"
    )
    # Optional: the custom app's API secret key. Needed only to verify inbound
    # webhooks (real-time sales). Stored encrypted; safe to omit for polling.
    api_secret: Optional[str] = Field(default=None, min_length=8)
    sync_products: bool = True
    sync_inventory: bool = True
    sync_orders: bool = True


class SyncScope(BaseModel):
    sync_products: bool = True
    sync_inventory: bool = True
    sync_orders: bool = True


class IntegrationStatus(BaseModel):
    provider: str
    connected: bool
    status: str
    shop_domain: Optional[str] = None
    target_industry: Optional[str] = None
    last_sync_at: Optional[datetime] = None
    last_sync_status: Optional[str] = None
    last_sync_stats: dict = Field(default_factory=dict)
    error_message: Optional[str] = None
    # Echoed shop name from the most recent validation/sync, if known.
    shop_name: Optional[str] = None


class SyncAccepted(BaseModel):
    status: str
    detail: str


class LiveSaleRow(BaseModel):
    sale_time: datetime
    sku_code: Optional[str] = None
    description: Optional[str] = None
    units: int
    revenue: Optional[float] = None
    order_id: Optional[str] = None


class LiveSalesSummary(BaseModel):
    connected: bool
    today_units: int = 0
    today_revenue: float = 0.0
    today_orders: int = 0
    last_sale_at: Optional[datetime] = None
    # 24 hourly unit buckets, oldest → newest.
    sparkline_hourly: list[int] = Field(default_factory=list)
    recent: list[LiveSaleRow] = Field(default_factory=list)
