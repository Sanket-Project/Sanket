"""A hybrid run's ML baseline is saved too. It must never become the forecast planners act on."""
import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from board_fixtures import order, seed_board

from app.models.forecast import ForecastRun
from app.services.forecast_board import board
from app.services.hybrid_forecast import _fetch_ml_baseline


async def test_the_baseline_request_says_it_belongs_to_a_scenario():
    sent = {}

    def ml(request: httpx.Request) -> httpx.Response:
        sent.update(json.loads(request.content))
        return httpx.Response(200, json={"rows": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(ml)) as http:
        await _fetch_ml_baseline(uuid.uuid4(), "fashion", 12, http_client=http)
    assert sent["scenario_baseline"] is True


@pytest.mark.parametrize(("mode", "advice"), [
    ("hybrid", "Order 140 units this week"),  # What ML now saves for a scenario's baseline.
    ("zero_shot", "Can't advise yet"),  # A real new forecast does need new advice.
])
async def test_only_a_real_forecast_replaces_the_one_advice_came_from(app_role_db, make_tenant, mode, advice):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, run = await seed_board(session, tenant, now=now)
        session.add(order(tenant, ids[0], run))
        session.add(ForecastRun(tenant_id=tenant, industry="fashion", horizon_weeks=12, status="completed",
                                completed_at=now + timedelta(minutes=5), metrics={"mode": mode},
                                model_stack=["chronos_zero_shot"]))
        await session.flush()
        data = await board(session, tenant_id=tenant, industry="fashion", now=now + timedelta(minutes=6))
    assert data["groups"]["good"]["cards"][0]["advice"]["text"] == advice
