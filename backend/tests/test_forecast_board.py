import uuid
from datetime import UTC, datetime, timedelta

from board_fixtures import order, seed_board
from sqlalchemy import select

from app.models.inventory import InventoryLevel
from app.models.product import Product, Sku
from app.services.forecast_board import board, board_cards, load_inputs


async def test_board_groups_every_sku_and_summarises_actions(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[9], run))
        await session.flush()
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["state"] == "ready"
    assert {k: v["count"] for k, v in data["groups"].items()} == {"good": 2, "mid": 5, "low": 3, "new": 0}
    assert data["summary"] == {"order": 1, "move": 0, "excess": 0, "needs_check": 0}
    assert data["groups"]["low"]["cards"][0]["sku_code"] == "BRD-009"  # Action comes first.
    assert data["advice"]["current"] is True


async def test_card_has_history_forecast_cover_and_trend(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    card = data["groups"]["good"]["cards"][0]
    assert card["sku_code"] == "BRD-000"
    assert card["product_name"] == "Synthetic kurta"
    assert card["variant"] == "Black M0"
    assert len(card["history"]) == 12
    assert card["history"][-1]["units"] == 100
    assert len(card["forecast"]) == 8
    assert card["forecast"][0]["p50"] == 10
    assert card["trend_pct"] == 0
    assert card["cover_days"] is not None
    assert card["advice"]["state"] == "none"
    assert card["advice"]["note"].startswith("Stock lasts")


async def test_no_action_needs_decisions_to_have_run(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, refreshed=False)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["advice"]["current"] is False
    assert "worked out" in data["advice"]["blocked_reason"]
    assert data["groups"]["good"]["cards"][0]["advice"]["state"] == "blocked"
    assert data["summary"]["needs_check"] == 10


async def test_an_old_forecast_blocks_advice_and_says_so(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now - timedelta(days=20))
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["state"] == "ready"
    assert data["advice"]["forecast_too_old"] is True
    assert data["advice"]["current"] is False
    assert "days old" in data["advice"]["blocked_reason"]
    assert data["groups"]["good"]["cards"][0]["advice"]["state"] == "blocked"


async def test_an_open_decision_does_not_outlive_an_old_forecast(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now - timedelta(days=20))
        session.add(order(tenant, ids[0], run))
        await session.flush()
        inputs = await load_inputs(session, tenant_id=tenant, industry="fashion", now=now)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert inputs.open_decisions == {}
    assert data["groups"]["good"]["cards"][0]["sku_code"] == "BRD-000"
    assert data["groups"]["good"]["cards"][0]["advice"]["state"] == "blocked"
    assert data["summary"]["order"] == 0


async def _add_unsold_sku(session, tenant, now, code, *, on_hand=None):
    product = await session.scalar(select(Product.id).where(Product.tenant_id == tenant))
    sku = uuid.uuid4()
    session.add(Sku(id=sku, tenant_id=tenant, industry="fashion", product_id=product, sku_code=code,
                    attributes={}, created_at=now - timedelta(days=200)))
    await session.flush()
    if on_hand is not None:
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=sku, location="Delhi",
                                   on_hand_units=on_hand, reserved_units=0, inbound_units=0, as_of=now))
        await session.flush()
    return sku


async def test_a_sku_with_no_stock_record_is_shown_not_hidden(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        await _add_unsold_sku(session, tenant, now, "BRD-099")
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    cards = {card["sku_code"]: card for card in data["groups"]["low"]["cards"]}
    assert data["groups"]["low"]["count"] == 4
    assert cards["BRD-099"]["advice"]["state"] == "blocked"
    assert cards["BRD-099"]["advice"]["note"] == "No stock recorded for this SKU."
    assert data["hidden_no_stock_no_sales"] == 0


async def test_recorded_zero_stock_with_no_sales_is_left_off_and_counted(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        await _add_unsold_sku(session, tenant, now, "BRD-098", on_hand=0)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["groups"]["low"]["count"] == 3
    assert data["hidden_no_stock_no_sales"] == 1


async def test_stale_stock_blocks_advice_rather_than_counting_as_zero(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, stock=False)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["groups"]["good"]["cards"][0]["advice"]["note"] == "No stock recorded for this SKU."


async def test_too_few_skus_come_back_as_one_list(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, speeds=(30, 20, 10))
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["state"] == "few_skus"
    assert data["groups"]["all"]["count"] == 3


async def test_no_forecast_and_no_sales_states(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        empty = await board(session, tenant_id=tenant, industry="fashion", now=now)
        await seed_board(session, tenant, now=now - timedelta(days=200))
        stale_sales = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert empty["state"] == "no_forecast"
    assert stale_sales["state"] == "no_sales"


async def test_a_workspace_of_only_new_skus_is_a_list_not_no_sales(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, weeks=3)
        data = await board(session, tenant_id=tenant, industry="fashion", now=now)
    assert data["state"] == "few_skus"
    assert data["groups"]["all"]["count"] == 10
    assert {card["group"] for card in data["groups"]["all"]["cards"]} == {"new"}


async def test_search_matches_product_name_and_filters_apply(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
        await session.flush()
        by_name = await board(session, tenant_id=tenant, industry="fashion", search="kurta", now=now)
        by_code = await board(session, tenant_id=tenant, industry="fashion", search="brd-009", now=now)
        orders = await board(session, tenant_id=tenant, industry="fashion", filter_="order", now=now)
        needs = await board(session, tenant_id=tenant, industry="fashion", needs=True, now=now)
    assert sum(g["count"] for g in by_name["groups"].values()) == 10
    assert by_code["groups"]["low"]["count"] == 1
    assert orders["groups"]["good"]["count"] == 1
    assert orders["groups"]["mid"]["count"] == 0
    assert needs["groups"]["good"]["count"] == 1


async def test_cards_page_through_one_group(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        page = await board_cards(session, tenant_id=tenant, industry="fashion", group="mid", offset=2, limit=2, now=now)
    assert page["total"] == 5
    assert [card["sku_code"] for card in page["cards"]] == ["BRD-004", "BRD-005"]


async def test_routes_are_tenant_isolated(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    response = await client.get("/api/v1/forecasts/board", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["groups"]["good"]["count"] == 2
    response = await client.get("/api/v1/forecasts/board/cards?group=low", headers=headers)
    assert response.json()["total"] == 3
    _, other = await signed_in_workspace()
    assert (await client.get("/api/v1/forecasts/board", headers=other)).json()["state"] == "no_forecast"


async def test_anonymous_board_is_rejected(client):
    assert (await client.get("/api/v1/forecasts/board")).status_code == 401
