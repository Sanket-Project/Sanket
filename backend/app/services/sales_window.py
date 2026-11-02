"""Per-SKU sales windows shared by the Buying Sheet and the SKU board."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale


async def sku_sales_windows(
    session: AsyncSession, tenant_id: UUID, industry: IndustryCode, now: datetime
) -> dict[UUID, Any]:
    rows = (
        await session.execute(
            select(
                HistoricalSale.sku_id,
                func.sum(HistoricalSale.units_sold).label("units_90"),
                func.sum(HistoricalSale.units_sold)
                .filter(HistoricalSale.sale_time >= now - timedelta(days=30))
                .label("sold"),
                func.min(HistoricalSale.sale_time).label("first_sale"),
            )
            .where(
                HistoricalSale.tenant_id == tenant_id,
                HistoricalSale.industry == industry,
                HistoricalSale.sale_time >= now - timedelta(days=90),
                HistoricalSale.sale_time <= now,
            )
            .group_by(HistoricalSale.sku_id)
        )
    ).all()
    return {r.sku_id: r for r in rows}


async def first_sales(
    session: AsyncSession, tenant_id: UUID, industry: IndustryCode, now: datetime
) -> dict[UUID, datetime]:
    """The all-time first sale. ``sku_sales_windows`` only sees the last 90 days."""
    rows = (
        await session.execute(
            select(HistoricalSale.sku_id, func.min(HistoricalSale.sale_time).label("first_sale"))
            .where(
                HistoricalSale.tenant_id == tenant_id,
                HistoricalSale.industry == industry,
                HistoricalSale.sale_time <= now,
            )
            .group_by(HistoricalSale.sku_id)
        )
    ).all()
    return {r.sku_id: r.first_sale for r in rows}
