import uuid
from datetime import UTC, datetime, timedelta

from board_fixtures import order, seed_board
from test_cache import FakeRedis

from app.core.cache import ResponseCache
from app.core.calendar import current_week_start
from app.models.enums import IndustryCode
from app.models.forecast import ForecastRun
from app.models.trend import HybridForecastRun
from app.services.decision_builder import latest_completed_run
from app.services.forecast_board import board, board_cards
from app.services.forecast_board_why import why
from app.services.hybrid_board import hybrid_weeks, latest_hybrid


def scenario(tenant, ids, now):
    monday = current_week_start(now)
    weeks = [(monday + timedelta(weeks=w)).isoformat() for w in range(-1, 10)]
    return HybridForecastRun(
        id=uuid.uuid4(), tenant_id=tenant, industry="fashion", horizon_weeks=11, status="completed", completed_at=now,
        result={"explanation": {"median_shift_pct": 0.04, "drivers": [
                    {"source": "google_trends", "kind": "search_interest", "series_key": "google:kurta",
                     "contribution_pct": 0.04, "signal_score": 0.5}]},
                "series": [{"sku_id": str(sku), "ds": weeks, "p10": [100] * 11, "p50": [104] * 11, "p90": [120] * 11,
                            "baseline_p50": [100] * 11} for sku in ids]},
    )


async def test_hybrid_cards_use_hybrid_lines_but_baseline_advice(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
        session.add(scenario(tenant, ids, now))
        await session.flush()
        data = await board(session, tenant_id=tenant, industry="fashion", source="hybrid", now=now)
        baseline = await board(session, tenant_id=tenant, industry="fashion", now=now)
    card = data["groups"]["good"]["cards"][0]
    assert card["forecast"][0]["p50"] == 104
    assert card["forecast"][0]["week"] == current_week_start(now).isoformat()
    assert len(card["forecast"]) == 8
    assert card["advice"]["text"] == "Order 140 units this week"
    assert data["hybrid"]["shift_pct"] == 4.0
    assert baseline["groups"]["good"]["cards"][0]["forecast"][0]["p50"] == 10
    assert baseline["hybrid"] is None


async def test_no_hybrid_run_is_an_honest_empty_state(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        data = await board(session, tenant_id=tenant, industry="fashion", source="hybrid", now=now)
    assert data["state"] == "no_hybrid_run"
    assert data["groups"] == {}


async def test_see_all_never_swaps_in_the_normal_forecast_without_a_hybrid_run(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
        page = await board_cards(session, tenant_id=tenant, industry="fashion", group="good", source="hybrid", now=now)
    assert page["total"] == 0
    assert page["cards"] == []


async def test_a_sku_missing_from_the_scenario_has_no_forecast_line(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
        session.add(scenario(tenant, ids[1:], now))
        await session.flush()
        page = await board_cards(session, tenant_id=tenant, industry="fashion", group="good", source="hybrid", now=now)
    assert {card["sku_code"]: bool(card["forecast"]) for card in page["cards"]} == {"BRD-000": False, "BRD-001": True}


async def test_why_says_the_change_applies_to_every_sku(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
        session.add(scenario(tenant, ids, now))
        await session.flush()
        data = await why(session, tenant_id=tenant, industry="fashion", sku_id=ids[0], source="hybrid", now=now)
        plain = await why(session, tenant_id=tenant, industry="fashion", sku_id=ids[0], now=now)
    assert data["hybrid"]["message"] == ("Trend signals moved every SKU by the same +4.0%. "
                                         "This has not been proven to improve accuracy.")
    assert data["hybrid"]["drivers"][0]["series_key"] == "google:kurta"
    assert plain["hybrid"] is None


async def test_scenario_runs_never_drive_decisions(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(scenario(tenant, ids, now))
        # A finished hybrid run also writes this row to forecast_runs, for the accuracy page.
        session.add(ForecastRun(tenant_id=tenant, industry="fashion", horizon_weeks=11, status="completed",
                                completed_at=now + timedelta(minutes=5), metrics={"mode": "scenario"},
                                model_stack=["hybrid-trend-fused"]))
        await session.flush()
        latest = await latest_completed_run(session, tenant, IndustryCode.fashion)
    assert latest.id == run


async def test_rls_hides_a_run_from_another_workspace(app_role_db, make_tenant):
    tenant, other = await make_tenant(), await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now)
        stored = scenario(tenant, ids, now)
        run_id = stored.id
        session.add(stored)
    async with app_role_db.session(str(other)) as session:
        assert await latest_hybrid(session, tenant, IndustryCode.fashion) is None
        assert await hybrid_weeks(session, tenant, run_id, ids, now) == {}


async def test_the_response_cache_keeps_each_source_apart(client, signed_in_workspace, app_role_db, monkeypatch):
    tenant, headers = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=datetime.now(UTC))
    cache = ResponseCache(FakeRedis())
    monkeypatch.setattr("app.routers.forecast_board.get_response_cache", lambda request: cache)

    empty = await client.get("/api/v1/forecasts/board/cards?group=good&source=hybrid", headers=headers)
    cards = await client.get("/api/v1/forecasts/board/cards?group=good", headers=headers)
    assert empty.json()["cards"] == []
    assert len(cards.json()["cards"]) == 2

    missing = await client.get("/api/v1/forecasts/board?source=hybrid", headers=headers)
    ready = await client.get("/api/v1/forecasts/board", headers=headers)
    assert missing.json()["state"] == "no_hybrid_run"
    assert ready.json()["state"] == "ready"
