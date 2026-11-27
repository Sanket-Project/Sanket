import uuid
from datetime import UTC, datetime

from board_fixtures import order, seed_board
from sqlalchemy import select, update

from app.models.enums import DecisionKind, DecisionStatus, DecisionUrgency
from app.models.forecast import ForecastRun
from app.models.inventory import InventoryLevel
from app.models.product import Sku
from app.models.recommendation import Recommendation


async def test_why_explains_an_order_by_warehouse(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
    response = await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["title"] == "Why order 140 units?"
    assert data["group"] == "good"
    assert sum(row["units"] for row in data["working"][:-1]) == 140
    assert [row["name"] for row in data["warehouses"]] == ["Delhi", "Pune"]
    assert data["warehouses"][0]["available_units"] == 500
    assert "Buying Sheet" in " ".join(data["flags"])
    assert data["facts"]


async def test_why_says_so_when_nothing_is_needed(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[1]}/why", headers=headers)).json()
    assert data["title"] == "Why no action is needed"
    assert data["working"] == []
    assert any(fact.startswith("Forecast data score is ") for fact in data["facts"])  # Recomputed: no decision.


async def test_why_shows_only_this_skus_tenant_model_explanation(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    explanation = "The published Pongal calendar is the strongest input to the forecast adjustment."
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=datetime.now(UTC))
        await session.execute(update(ForecastRun).where(ForecastRun.id == run).values(metrics={
            "validation_status": "validated_tenant_hybrid", "model_lineage": {
                "interval_validation": "held_out_empirical", "calibrated_sku_ids": [str(ids[1])],
                "sku_explanations": {str(ids[1]): explanation},
            },
        }))
    selected = await client.get(f"/api/v1/forecasts/board/skus/{ids[1]}/why", headers=headers)
    other = await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)
    assert explanation in selected.json()["facts"]
    assert explanation not in other.json()["facts"]


async def test_why_lists_a_safety_buffer_change_as_also_suggested(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(Recommendation(
            tenant_id=tenant, industry="fashion", sku_id=ids[1], run_id=run, kind=DecisionKind.safety_stock_update,
            status=DecisionStatus.open, urgency=DecisionUrgency.low, headline="Set the safety buffer to 40 units",
            recommended_units=40, confidence=80, confidence_band="high", inputs={}, economics={},
        ))
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[1]}/why", headers=headers)).json()
    assert data["title"] == "Why no action is needed"
    assert data["other_actions"] == ["Set the safety buffer to 40 units"]


async def test_why_flags_an_out_of_stock_sku(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
        await session.execute(update(InventoryLevel).where(InventoryLevel.sku_id == ids[0]).values(on_hand_units=0))
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)).json()
    assert any("out of stock" in flag for flag in data["flags"])


async def test_why_does_not_call_unrecorded_stock_out_of_stock(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, stock=False)
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)).json()
    assert not any("out of stock" in flag for flag in data["flags"])
    assert data["title"] == "Why there's no advice yet"


async def test_why_is_404_for_another_tenants_sku(client, signed_in_workspace, app_role_db):
    tenant, _ = await signed_in_workspace()
    _, other = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        sku = await session.scalar(select(Sku.id).where(Sku.tenant_id == tenant).limit(1))
    assert (await client.get(f"/api/v1/forecasts/board/skus/{sku}/why", headers=other)).status_code == 404
    assert (await client.get(f"/api/v1/forecasts/board/skus/{uuid.uuid4()}/why", headers=other)).status_code == 404


def _score_facts(data: dict) -> list[str]:
    return [fact for fact in data["facts"] if fact.startswith("Forecast data score is")]


async def test_why_shows_the_score_the_decision_used(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run, confidence=80))
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)).json()
    assert _score_facts(data) == ["Forecast data score is 80 out of 100"]


async def test_why_agrees_with_the_cards_check_note(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run, confidence=55))
    cards = (await client.get("/api/v1/forecasts/board/cards?group=good", headers=headers)).json()["cards"]
    card = next(item for item in cards if item["sku_id"] == str(ids[0]))
    assert "Forecast data score is 55 out of 100" in card["advice"]["note"]
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[0]}/why", headers=headers)).json()
    assert data["title"] == "Why check before ordering?"
    assert _score_facts(data) == ["Forecast data score is 55 out of 100"]


async def test_why_readiness_reasons_are_plain_words(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
    data = (await client.get(f"/api/v1/forecasts/board/skus/{ids[1]}/why", headers=headers)).json()
    assert data["readiness_reasons"]  # 12 weeks of history from a zero-shot forecast always loses points.
    text = " ".join(data["readiness_reasons"]).lower()
    for word in ("p10", "p90", "median", "ensemble", "backtest", "zero-shot", "interval", "z-score"):
        assert word not in text
