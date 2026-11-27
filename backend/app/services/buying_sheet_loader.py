"""Load company-wide aggregates inside the caller's tenant-scoped session."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.enums import IndustryCode
from app.models.forecast import ForecastRun
from app.models.inventory import InventoryLevel
from app.models.product import Product, Sku
from app.models.production_lock import ProductionLock
from app.models.tenant import Tenant, User
from app.services.buying_sheet import (
    DEFAULT_HORIZON,
    BuyingSheet,
    LockInput,
    SheetInputs,
    SkuInput,
    build_sheet,
    load_settings,
)
from app.services.decision_builder import build_decisions
from app.services.decision_engine import PolicyConfig
from app.services.planning_inputs import future_forecast_bands, is_run_fresh, stock_is_stale
from app.services.sales_window import sku_sales_windows


async def load_sheet(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    industry: str,
    policy: PolicyConfig,
    now: datetime,
    horizon: int = DEFAULT_HORIZON,
) -> BuyingSheet:
    ind = IndustryCode(industry)
    tenant = await session.get(Tenant, tenant_id)
    winning, moderate = load_settings(tenant.settings if tenant else None)
    result = await build_decisions(
        session, tenant_id=tenant_id, industry=industry, policy=policy, now=now
    )
    run = await session.get(ForecastRun, result.run_id) if result.run_id else None
    bands = await future_forecast_bands(session, tenant_id, run.id, now) if run else {}
    # Use the same ordered cap as build_decisions, including inactive entries.
    eligible = set(list(bands)[: get_settings().forecast_max_skus])
    reason = result.reason if run is None or not is_run_fresh(run, now) or not bands else None
    rows = (
        await session.execute(
            select(Sku, Product)
            .join(Product, Product.id == Sku.product_id)
            .where(
                Sku.tenant_id == tenant_id,
                Sku.industry == ind,
                Sku.is_active.is_(True),
                Product.tenant_id == tenant_id,
                Product.industry == ind,
            )
        )
    ).all()
    sales_by_sku = await sku_sales_windows(session, tenant_id, ind, now)
    stock = (
        await session.execute(
            select(
                InventoryLevel.sku_id,
                func.sum(
                    func.greatest(0, InventoryLevel.on_hand_units - InventoryLevel.reserved_units)
                ).label("available"),
                func.sum(InventoryLevel.inbound_units).label("inbound"),
                func.min(InventoryLevel.as_of).label("oldest"),
            )
            .where(InventoryLevel.tenant_id == tenant_id, InventoryLevel.industry == ind)
            .group_by(InventoryLevel.sku_id)
        )
    ).all()
    stock_by_sku = {r.sku_id: r for r in stock}
    skus = []
    for sku, product in rows:
        sale, level = sales_by_sku.get(sku.id), stock_by_sku.get(sku.id)
        attrs = sku.attributes or {}
        skus.append(
            SkuInput(
                sku_id=str(sku.id),
                sku_code=sku.sku_code,
                product_id=str(product.id),
                name=product.name,
                category=product.category,
                colour=attrs.get("color"),
                size=attrs.get("size"),
                sold=float(sale.sold or 0) if sale else 0,
                units_90=float(sale.units_90) if sale else 0,
                first_sale=sale.first_sale if sale else None,
                weekly_forecast=tuple(bands[sku.id].p50) if sku.id in eligible else None,
                in_stock=float(level.available) if level else None,
                on_order=float(level.inbound) if level else None,
                stock_stale=level is None or stock_is_stale(level.oldest, now),
                evaluated=str(sku.id) in result.valid_until,
                unit_cost=float(sku.unit_cost) if sku.unit_cost is not None else None,
                currency=sku.currency,
            )
        )
    locks = (
        await session.execute(
            select(ProductionLock, User.full_name)
            .join(User, User.id == ProductionLock.locked_by)
            .where(
                ProductionLock.tenant_id == tenant_id,
                ProductionLock.industry == ind,
                ProductionLock.released_at.is_(None),
            )
        )
    ).all()
    inputs = SheetInputs(
        tuple(skus),
        str(run.id) if run else None,
        run.completed_at if run else None,
        reason,
        tuple(result.decisions),
        policy.min_confidence_to_act,
        tuple(
            LockInput(
                str(lock.id),
                str(lock.product_id),
                lock.colour,
                lock.quantities,
                tuple(lock.skipped_sizes),
                lock.horizon_days,
                lock.expected_on,
                full_name,
                lock.locked_at,
            )
            for lock, full_name in locks
        ),
        bool((tenant.settings or {}).get("sample_data")) if tenant else False,
    )
    return build_sheet(
        inputs, winning_count=winning, moderate_count=moderate, now=now, horizon=horizon
    )
