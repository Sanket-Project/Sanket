from datetime import UTC, datetime
from io import BytesIO

import openpyxl
from board_fixtures import order, seed_board


async def test_download_lists_group_advice_and_reason(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    assert response.status_code == 200, response.text
    assert "sanket_sku_board_fashion" in response.headers["content-disposition"]
    sheet = openpyxl.load_workbook(BytesIO(response.content)).active
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0] == ("Group", "Product", "SKU", "Units per week", "Trend", "Advice", "Reason", "Days of stock")
    assert rows[1][:3] == ("Good", "Synthetic kurta, Black M0", "BRD-000")
    assert rows[1][5] == "Order 140 units this week"
    assert len(rows) == 11


async def test_trend_reads_as_a_percentage_without_an_apostrophe(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    sheet = openpyxl.load_workbook(BytesIO(response.content)).active
    trends = {row[4] for row in sheet.iter_rows(min_row=2, values_only=True)}
    assert trends == {"+0%"}  # Flat sales: every SKU is 0% against the 4 weeks before.


async def test_download_is_empty_without_a_forecast(client, signed_in_workspace):
    _, headers = await signed_in_workspace()
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    assert response.status_code == 200
    assert len(list(openpyxl.load_workbook(BytesIO(response.content)).active.iter_rows())) == 1
