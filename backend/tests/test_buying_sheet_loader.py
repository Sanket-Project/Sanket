import uuid
from datetime import timedelta

import pytest
from sqlalchemy import event, func, select, text
from test_buying_sheet import NOW

from app.models.forecast import ForecastResult, ForecastRun
from app.models.inventory import InventoryLevel
from app.models.product import Product, Sku
from app.models.recommendation import Recommendation
from app.models.sales import HistoricalSale
from app.services.buying_sheet_loader import load_sheet
from app.services.decision_engine import PolicyConfig


async def seed(
    session,
    tenant,
    *,
    count=12,
    category="Apparel",
    industry="fashion",
    forecast=True,
    stock=True,
    sales=True,
    age=0,
    now=NOW,
):
    pid, rid = uuid.uuid4(), uuid.uuid4()
    session.add(
        Product(
            id=pid, tenant_id=tenant, industry=industry, name="Synthetic style", category=category
        )
    )
    await session.flush()
    ids = [uuid.uuid4() for _ in range(count)]
    for i, sid in enumerate(ids):
        session.add(
            Sku(
                id=sid,
                tenant_id=tenant,
                industry=industry,
                product_id=pid,
                sku_code=f"TEST-{industry}-{i:03}-M",
                attributes={"color": f"Colour {i}", "size": "M"},
            )
        )
    await session.flush()
    if forecast:
        session.add(
            ForecastRun(
                id=rid,
                tenant_id=tenant,
                industry=industry,
                horizon_weeks=8,
                status="completed",
                completed_at=now - timedelta(days=age),
            )
        )
        await session.flush()
    for sid in ids:
        if sales:
            for days, units in [(60, 20), (10, 6), (-1, 999)]:
                session.add(
                    HistoricalSale(
                        tenant_id=tenant,
                        industry=industry,
                        sku_id=sid,
                        sale_time=now - timedelta(days=days),
                        units_sold=units,
                    )
                )
        if stock:
            session.add(
                InventoryLevel(
                    tenant_id=tenant,
                    industry=industry,
                    sku_id=sid,
                    location="A",
                    on_hand_units=5,
                    reserved_units=10,
                    inbound_units=3,
                    as_of=now,
                )
            )
            session.add(
                InventoryLevel(
                    tenant_id=tenant,
                    industry=industry,
                    sku_id=sid,
                    location="B",
                    on_hand_units=7,
                    reserved_units=1,
                    inbound_units=2,
                    as_of=now,
                )
            )
        if forecast:
            for week in range(-1, 8):
                session.add(
                    ForecastResult(
                        tenant_id=tenant,
                        run_id=rid,
                        sku_id=sid,
                        forecast_date=(
                            now - timedelta(days=now.weekday()) + timedelta(weeks=week)
                        ).date(),
                        p10=8,
                        p50=10 if week >= 0 else 999,
                        p90=12,
                        model_name="synthetic",
                    )
                )
    await session.flush()
    return ids


async def load(db, tenant):
    async with db.session(str(tenant)) as session:
        return await load_sheet(
            session, tenant_id=tenant, industry="fashion", policy=PolicyConfig(), now=NOW
        )


async def test_loader_real_aggregates_and_read_only(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        ids = await seed(session, tenant)
    sheet = await load(app_role_db, tenant)
    assert sheet.state == "ready"
    style = sheet.winning[0]
    assert style.totals.sold == 72
    assert style.totals.forecast == pytest.approx(10 * 45 / 7 * 12)
    assert style.totals.in_stock == 72  # floor per location, then sum
    assert style.colours[0].cells["M"].on_order == 5
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(select(func.count()).select_from(Recommendation)) == 0
    assert style.colours[0].cells["M"].to_order == 54  # 64.29 forecast - 6 stock - 5 on order, rounded up
    assert {c.cells["M"].sku_id for c in style.colours} == {str(i) for i in ids}


async def test_rls_prevents_cross_tenant_load(app_role_db, make_tenant):
    a, b = await make_tenant(), await make_tenant()
    async with app_role_db.session(str(b)) as session:
        await seed(session, b)
    async with app_role_db.session(str(a)) as session:
        assert await session.scalar(select(func.count()).select_from(Sku)) == 0
        sheet = await load_sheet(
            session, tenant_id=b, industry="fashion", policy=PolicyConfig(), now=NOW
        )
    assert sheet.state == "no_forecast"
    assert not sheet.winning


@pytest.mark.parametrize(
    ("options", "state"),
    [
        ({"forecast": False}, "no_forecast"),
        ({"age": 15}, "no_forecast"),
        ({"sales": False}, "no_sales"),
        ({"count": 11}, "no_sales"),
        ({"category": "Imported"}, "no_styles"),
        ({"stock": False}, "ready"),
    ],
)
async def test_loader_states(app_role_db, make_tenant, options, state):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, **options)
    sheet = await load(app_role_db, tenant)
    assert sheet.state == state
    if state == "ready":
        cell = sheet.winning[0].colours[0].cells["M"]
        assert cell.in_stock is None
        assert cell.to_order is None
        assert cell.status == "stock_stale"
    else:
        assert sheet.reason
        assert not sheet.winning


async def test_industry_inactive_forecast_cap_and_stock_age(app_role_db, make_tenant, monkeypatch):
    from app.config import get_settings

    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        ids = await seed(session, tenant, count=13)
        (await session.get(Sku, ids[-1])).is_active = False
        await session.execute(
            text("UPDATE inventory_levels SET as_of=:d WHERE sku_id=:s"),
            {"d": NOW - timedelta(days=31), "s": ids[0]},
        )
        await seed(session, tenant, industry="electronics")
    monkeypatch.setattr(get_settings(), "forecast_max_skus", 2)
    sheet = await load(app_role_db, tenant)
    assert sheet.coverage["sheet_skus"] == 12
    assert sheet.coverage["forecast_skus"] <= 2
    assert sheet.winning[0].totals.sold == 72
    cells = [c.cells["M"] for c in sheet.winning[0].colours]
    assert all(
        c.forecast is None and c.to_order is None for c in cells if c.status == "no_forecast"
    )


async def test_queries_do_not_scale_per_sku(app_role_db, make_tenant):
    counts = []
    for count in (12, 40):
        tenant = await make_tenant()
        async with app_role_db.session(str(tenant)) as session:
            await seed(session, tenant, count=count)
        queries = []

        def record(conn, cursor, statement, parameters, context, executemany, queries=queries):
            queries.append(statement)

        event.listen(app_role_db._engine.sync_engine, "before_cursor_execute", record)
        try:
            await load(app_role_db, tenant)
        finally:
            event.remove(app_role_db._engine.sync_engine, "before_cursor_execute", record)
        counts.append(len(queries))
    assert counts[0] == counts[1]


async def test_loader_passes_unit_cost_into_the_plan_summary(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant)
        await session.execute(text("UPDATE skus SET unit_cost = 250, currency = 'INR'"))
    sheet = await load(app_role_db, tenant)
    assert sheet.summary.units_to_make == 54 * 12
    assert (sheet.summary.cost, sheet.summary.cost_currency) == (54 * 12 * 250.0, "INR")
