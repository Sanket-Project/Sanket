"""One warehouse's sales, across every spelling of its name."""
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale
from tests.test_sales_currency import _sku


async def seed(db_session, tenant, sku, now):
    for location, units in ((" Delhi ", 2), ("delhi", 3), ("Pune", 7), (None, 11)):
        db_session.add(HistoricalSale(tenant_id=tenant, sku_id=sku, industry=IndustryCode.fashion, sale_time=now,
                                      channel="pos", location=location, units_sold=units,
                                      gross_revenue=Decimal(units * 100), net_revenue=Decimal(units * 100), returns=0))
    await db_session.commit()


async def test_summary_timeseries_and_top_products_follow_the_warehouse(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LOC-1", "INR")
    await seed(db_session, tenant, sku, datetime.now(UTC) - timedelta(minutes=5))

    everywhere = (await client.get("/api/v1/analytics/sales/summary", headers=headers)).json()
    assert everywhere["today"]["units_sold"] == 23
    delhi = (await client.get("/api/v1/analytics/sales/summary?location=delhi", headers=headers)).json()
    assert delhi["today"]["units_sold"] == 5
    assert delhi["today"]["gross_revenue"] == 500

    series = (await client.get("/api/v1/analytics/sales/timeseries?location=pune", headers=headers)).json()
    assert sum(point["units_sold"] or 0 for point in series["series"]) == 7

    top = (await client.get("/api/v1/analytics/sales/top-products?period=all&location=delhi", headers=headers)).json()
    assert top["products"][0]["units_sold"] == 5


async def test_an_unknown_warehouse_is_empty_not_everything(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LOC-2", "INR")
    await seed(db_session, tenant, sku, datetime.now(UTC) - timedelta(minutes=5))
    top = (await client.get("/api/v1/analytics/sales/top-products?period=all&location=nowhere", headers=headers)).json()
    assert top["products"] == []
