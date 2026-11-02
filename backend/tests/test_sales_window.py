from datetime import UTC, datetime, timedelta

from test_buying_sheet_loader import seed

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale
from app.services.sales_window import first_sales, sku_sales_windows


async def test_window_counts_ninety_days_and_first_sale_is_all_time(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids = await seed(session, tenant, count=1, forecast=False, stock=False, now=now)
        old = now - timedelta(days=200)
        session.add(
            HistoricalSale(
                tenant_id=tenant, industry="fashion", sku_id=ids[0], sale_time=old, units_sold=500
            )
        )
        await session.flush()
        windows = await sku_sales_windows(session, tenant, IndustryCode.fashion, now)
        firsts = await first_sales(session, tenant, IndustryCode.fashion, now)
    assert float(windows[ids[0]].units_90) == 26  # 20 + 6; the sale dated tomorrow is excluded.
    assert firsts[ids[0]] == old
