"""Synthetic board data: one product whose SKUs sell at known speeds."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from app.core.calendar import current_week_start, week_start_instant
from app.models.enums import DecisionKind, DecisionStatus, DecisionUrgency
from app.models.forecast import ForecastResult, ForecastRun
from app.models.inventory import InventoryLevel
from app.models.product import Product, Sku
from app.models.recommendation import Recommendation
from app.models.sales import HistoricalSale

SPEEDS = (100, 90, 80, 70, 60, 50, 40, 30, 20, 10)


async def seed_board(session, tenant, *, now: datetime, speeds=SPEEDS, locations=("Delhi", "Pune"),
                     forecast=True, stock=True, refreshed=True, weeks=12):
    product = uuid.uuid4()
    session.add(Product(id=product, tenant_id=tenant, industry="fashion", name="Synthetic kurta", category="Kurtas"))
    await session.flush()
    ids = [uuid.uuid4() for _ in speeds]
    for i, sku in enumerate(ids):
        session.add(Sku(id=sku, tenant_id=tenant, industry="fashion", product_id=product,
                        sku_code=f"BRD-{i:03}", attributes={"color": "Black", "size": f"M{i}"}))
    await session.flush()
    # Aligned to complete weeks, so every test sees one sale a week on any day it runs.
    this_week = current_week_start(now)
    for sku, speed in zip(ids, speeds, strict=True):
        for week in range(weeks):
            sold_at = week_start_instant(this_week - timedelta(weeks=week + 1)) + timedelta(days=2)
            session.add(HistoricalSale(tenant_id=tenant, industry="fashion", sku_id=sku,
                                       sale_time=sold_at, units_sold=speed,
                                       location=locations[week % len(locations)]))
        if stock:
            for place in locations:
                session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=sku, location=place,
                                           on_hand_units=500, reserved_units=0, inbound_units=0, as_of=now))
    run = uuid.uuid4()
    if forecast:
        metrics = {"decisions_refreshed_at": now.isoformat()} if refreshed else {}
        session.add(ForecastRun(id=run, tenant_id=tenant, industry="fashion", horizon_weeks=8,
                                status="completed", completed_at=now, metrics=metrics, model_stack=["chronos"]))
        await session.flush()
        monday = (now - timedelta(days=now.weekday())).date()
        for sku in ids:
            for week in range(10):
                session.add(ForecastResult(tenant_id=tenant, run_id=run, sku_id=sku,
                                           forecast_date=monday + timedelta(weeks=week),
                                           p10=8, p50=10, p90=12, model_name="synthetic"))
    await session.flush()
    return ids, run


def order(tenant, sku, run, *, units=140, urgency=DecisionUrgency.high, confidence=80, status=DecisionStatus.open,
          decided_at=None):
    return Recommendation(
        tenant_id=tenant, industry="fashion", sku_id=sku, run_id=run, kind=DecisionKind.purchase_order,
        status=status, urgency=urgency, headline=f"Raise a purchase order for {units} units",
        recommended_units=units, confidence=confidence, confidence_band="high", decided_at=decided_at,
        inputs={"days_of_cover": 9.0, "lead_time_days": 14, "protection_days": 42, "demand_p50_over_window": 180.0,
                "safety_stock_units": 40.0, "on_hand_units": 60.0, "reserved_units": 0.0, "inbound_units": 20.0,
                "position_units": 80.0, "moq": 1, "lead_time_assumed": False},
        economics={"currency": "INR"},
    )
