from datetime import UTC, datetime, timedelta
from decimal import Decimal

from board_fixtures import seed_board

from app.models.enums import IndustryCode
from app.models.sales import HistoricalSale


async def test_lists_one_warehouses_skus_highest_first_with_their_group(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, locations=("Delhi", "Pune"))
    response = await client.get("/api/v1/analytics/sales/branch-skus?location=delhi&lookback_days=90&limit=3", headers=headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total"] == 10
    assert [row["sku_code"] for row in data["skus"]] == ["BRD-000", "BRD-001", "BRD-002"]
    first = data["skus"][0]
    assert first["units_sold"] == 600  # 100 a week, in 6 of the 12 weeks.
    assert first["product_name"] == "Synthetic kurta"
    assert first["variant"] == "Black M0"
    assert first["group"] == "good"
    assert data["skus"][2]["group"] == "mid"


async def test_pages_and_is_scoped_to_the_tenant(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    _, other = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    page = (await client.get("/api/v1/analytics/sales/branch-skus?location=delhi&offset=9&limit=5", headers=headers)).json()
    assert [row["sku_code"] for row in page["skus"]] == ["BRD-009"]
    empty = (await client.get("/api/v1/analytics/sales/branch-skus?location=delhi", headers=other)).json()
    assert empty == {"location": "delhi", "total": 0, "offset": 0, "limit": 25, "skus": []}


async def test_a_missing_amount_is_unavailable_not_zero(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,))
        session.add(HistoricalSale(tenant_id=tenant, sku_id=ids[0], industry=IndustryCode.fashion, channel="pos",
                                   sale_time=now - timedelta(days=1), location="Delhi", units_sold=1,
                                   gross_revenue=Decimal(50), net_revenue=Decimal(50), returns=2))
    data = (await client.get("/api/v1/analytics/sales/branch-skus?location=delhi", headers=headers)).json()
    assert data["skus"][0]["gross_revenue"] is None
    assert data["skus"][0]["returns"] == 2
