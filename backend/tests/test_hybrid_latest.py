import uuid
from datetime import UTC, datetime, timedelta

from app.models.trend import HybridForecastRun


def hybrid_run(tenant, *, status="completed", when=None, skus=("a", "b")):
    return HybridForecastRun(
        id=uuid.uuid4(), tenant_id=tenant, industry="fashion", horizon_weeks=8, status=status,
        completed_at=when or datetime.now(UTC),
        result={"industry": "fashion", "horizon_weeks": 8, "explanation": {"median_shift_pct": 0.04, "drivers": []},
                "series": [{"sku_id": sku, "ds": ["2026-11-02"], "p10": [8], "p50": [10], "p90": [12],
                            "baseline_p50": [9]} for sku in skus]},
    )


async def test_latest_returns_the_newest_completed_run_without_series(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        session.add(hybrid_run(tenant, when=now - timedelta(days=2), skus=("old",)))
        newest = hybrid_run(tenant, when=now)
        session.add(newest)
        session.add(hybrid_run(tenant, status="failed", when=now + timedelta(minutes=1)))
    response = await client.get("/api/v1/forecast/hybrid/runs/latest", headers=headers)
    assert response.status_code == 200, response.text
    run = response.json()["run"]
    assert run["run_id"] == str(newest.id)
    assert run["series_count"] == 2
    assert "series" not in run["result"]
    assert run["result"]["explanation"]["median_shift_pct"] == 0.04


async def test_latest_is_empty_without_a_run_and_isolated_by_tenant(client, signed_in_workspace, app_role_db):
    tenant, _ = await signed_in_workspace()
    _, other = await signed_in_workspace()
    async with app_role_db.session(str(tenant)) as session:
        session.add(hybrid_run(tenant))
    response = await client.get("/api/v1/forecast/hybrid/runs/latest", headers=other)
    assert response.json() == {"run": None}


async def test_a_real_run_id_still_reaches_the_poll_route(client, signed_in_workspace):
    _, headers = await signed_in_workspace()
    response = await client.get(f"/api/v1/forecast/hybrid/runs/{uuid.uuid4()}", headers=headers)
    assert response.status_code == 404
