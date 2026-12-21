import uuid
from datetime import UTC, datetime
from io import BytesIO

import openpyxl
from board_fixtures import order, seed_board
from sqlalchemy import update

from app.models.enums import DecisionKind, DecisionStatus, DecisionUrgency, LocationKind
from app.models.location import Location
from app.models.product import Product, Sku
from app.models.recommendation import Recommendation


async def _rename(app_role_db, tenant, *, product: str | None = None, sku_code: str | None = None) -> None:
    """Give the seeded product, or its first SKU (BRD-000), a name the export has to handle."""
    async with app_role_db.session(str(tenant)) as session:
        if product is not None:
            await session.execute(update(Product).where(Product.tenant_id == tenant).values(name=product))
        if sku_code is not None:
            await session.execute(
                update(Sku).where(Sku.tenant_id == tenant, Sku.sku_code == "BRD-000").values(sku_code=sku_code)
            )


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


async def test_control_characters_in_a_name_do_not_fail_the_download(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    await _rename(app_role_db, tenant, product="plain\x07bell")
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    assert response.status_code == 200, response.text
    rows = list(openpyxl.load_workbook(BytesIO(response.content)).active.iter_rows(values_only=True))
    assert rows[1][:2] == ("Good", "plainbell, Black M0")


async def test_text_that_starts_like_a_formula_is_stored_as_text(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    await _rename(app_role_db, tenant, product="=1+1 kurta", sku_code="=2+2")
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    sheet = openpyxl.load_workbook(BytesIO(response.content)).active
    assert sheet["B2"].value == "'=1+1 kurta, Black M0"
    assert sheet["C2"].value == "'=2+2"


async def test_a_warehouse_name_that_looks_like_a_formula_stays_inert_in_the_reason(
    client, signed_in_workspace, app_role_db
):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    hostile = '=HYPERLINK("http://example.invalid","open")'
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        source = Location(id=uuid.uuid4(), tenant_id=tenant, code="north", name=hostile,
                          kind=LocationKind.warehouse)
        destination = Location(id=uuid.uuid4(), tenant_id=tenant, code="pune", name="Pune",
                               kind=LocationKind.store)
        session.add_all([source, destination])
        await session.flush()
        session.add(Recommendation(
            tenant_id=tenant, industry="fashion", sku_id=ids[0], run_id=run,
            location_id=destination.id, source_location_id=source.id,
            kind=DecisionKind.transfer, status=DecisionStatus.open, urgency=DecisionUrgency.high,
            headline="Move 40 units to Pune", recommended_units=40, confidence=80, confidence_band="high",
            inputs={}, economics={"currency": "INR"},
        ))
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    sheet = openpyxl.load_workbook(BytesIO(response.content)).active
    assert sheet["G2"].value == f"From {hostile}, which has extra"
    assert sheet["G2"].data_type == "s"


async def test_a_shop_too_small_to_rank_gets_one_not_ranked_list(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, speeds=(100, 50, 20))
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    rows = list(openpyxl.load_workbook(BytesIO(response.content)).active.iter_rows(values_only=True))
    assert [row[0] for row in rows[1:]] == ["Not ranked"] * 3
    assert {row[2] for row in rows[1:]} == {"BRD-000", "BRD-001", "BRD-002"}


async def test_download_is_empty_without_a_forecast(client, signed_in_workspace):
    _, headers = await signed_in_workspace()
    response = await client.get("/api/v1/export/forecast-board.xlsx", headers=headers)
    assert response.status_code == 200
    assert len(list(openpyxl.load_workbook(BytesIO(response.content)).active.iter_rows())) == 1
