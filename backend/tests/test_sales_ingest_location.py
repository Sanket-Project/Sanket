from sqlalchemy import select

from app.models.sales import HistoricalSale
from tests.test_sales_currency import _sku


async def test_a_live_sale_keeps_its_warehouse(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LIVE-1", "INR")
    response = await client.post("/api/v1/analytics/sales/ingest", headers=headers,
                                 json={"sku_id": str(sku), "units_sold": 2, "gross_revenue": 100, "location": " Delhi "})
    assert response.status_code == 201, response.text
    sale = await db_session.scalar(select(HistoricalSale).where(HistoricalSale.tenant_id == tenant))
    assert sale.location == "Delhi"


async def test_a_blank_warehouse_stays_unassigned(client, db_session, signed_in_workspace):
    tenant, headers = await signed_in_workspace()
    sku = await _sku(db_session, tenant, "LIVE-2", "INR")
    await client.post("/api/v1/analytics/sales/ingest", headers=headers,
                      json={"sku_id": str(sku), "units_sold": 1, "location": "  "})
    sale = await db_session.scalar(select(HistoricalSale).where(HistoricalSale.tenant_id == tenant))
    assert sale.location is None
