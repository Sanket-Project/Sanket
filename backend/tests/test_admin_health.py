"""System health and fleet API metrics for the platform console (spec §10.6, §11.2)."""

from __future__ import annotations

import uuid

import httpx
from sqlalchemy import text

from app.services.admin.health import HEALTH_KEYS, Component, overall
from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
)

FLEET_EMPTY = (
    "No API requests recorded in the last 15 minutes. "
    "The API may be idle, or the metrics writer is failing."
)


class FakeRedis:
    def __init__(self, keys: set[str] | None = None, depth: dict[str, int] | None = None):
        self.keys = keys or set()
        self.depth = depth or {}

    async def ping(self) -> bool:
        return True

    async def exists(self, *keys: str) -> int:
        return sum(1 for k in keys if k in self.keys)

    async def zcard(self, key: str) -> int:
        return self.depth.get(key, 0)

    def register_script(self, _script: str):
        async def _allow(*_args, **_kwargs) -> int:
            return 0

        return _allow

    async def aclose(self) -> None:  # the app's lifespan closes its Redis client
        return None


def _app(client):
    return client._transport.app


async def _components(client, headers) -> dict[str, dict]:
    response = await client.get("/api/v1/admin/health", headers=headers)
    assert response.status_code == 200, response.text
    return {c["key"]: c for c in response.json()["components"]}


async def _clear_recent_metrics(db_session, minutes: int) -> None:
    await db_session.execute(
        text(
            "DELETE FROM platform_api_minute_metrics "
            "WHERE minute >= now() - make_interval(mins => :m)"
        ),
        {"m": minutes + 5},
    )
    await db_session.commit()


async def _metric_row(db_session, *, minutes_ago: int, group: str, buckets: list[int], e5: int = 0):
    await db_session.execute(
        text(
            "INSERT INTO platform_api_minute_metrics (minute, instance_id, route_group, requests, "
            "errors_4xx, errors_5xx, latency_buckets) VALUES "
            "(date_trunc('minute', now()) - make_interval(mins => :ago), :i, :g, :r, 0, :e5, :b)"
        ),
        {
            "ago": minutes_ago,
            "i": f"test-{uuid.uuid4().hex[:8]}:1",
            "g": group,
            "r": sum(buckets),
            "e5": e5,
            "b": buckets,
        },
    )
    await db_session.commit()


def test_overall_is_the_worst_status_with_not_configured_counted_ok():
    from datetime import UTC, datetime

    def c(status):
        return Component("k", "K", status, "", None, datetime.now(UTC))

    assert overall([c("ok"), c("not_configured")]) == "ok"
    assert overall([c("ok"), c("degraded")]) == "degraded"
    assert overall([c("degraded"), c("down"), c("ok")]) == "down"


async def test_health_lists_every_component_in_order(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers("support")
    response = await platform_client.get("/api/v1/admin/health", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert [c["key"] for c in body["components"]] == list(HEALTH_KEYS)
    assert all(c["checked_at"] for c in body["components"])
    assert body["overall"] in ("ok", "degraded", "down")
    assert body["checked_at"]


async def test_redis_unset_marks_queue_parts_not_configured(
    platform_client, platform_operator_headers
):
    _, headers = await platform_operator_headers()
    _app(platform_client).state.redis = None
    components = await _components(platform_client, headers)
    for key in ("redis", "forecast_worker", "release_worker", "leader_lease"):
        assert components[key]["status"] == "not_configured"
        assert components[key]["reason"] == "Redis is not configured; queues run in-process"


async def test_busy_forecast_queue_is_degraded(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()
    _app(platform_client).state.redis = FakeRedis(
        keys={
            "arq:queue:health-check",
            "sanket:release:health-check",
            "sanket:leader:background-singletons",
        },
        depth={"arq:queue": 25},
    )
    components = await _components(platform_client, headers)
    assert components["forecast_worker"]["status"] == "degraded"
    assert components["forecast_worker"]["reason"] == "25 jobs waiting (over 20)"
    assert components["release_worker"]["status"] == "ok"
    assert components["leader_lease"]["status"] == "ok"
    assert components["redis"]["status"] == "ok"


async def test_missing_worker_heartbeat_is_down(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()
    _app(platform_client).state.redis = FakeRedis()
    components = await _components(platform_client, headers)
    assert components["forecast_worker"]["status"] == "down"
    assert components["release_worker"]["status"] == "down"
    assert components["leader_lease"]["status"] == "down"


async def test_ml_ready_failure_is_degraded(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200 if request.url.path.endswith("/health") else 503)

    mock = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    _app(platform_client).state.http = mock
    try:
        components = await _components(platform_client, headers)
    finally:
        await mock.aclose()
    assert components["ml"]["status"] == "degraded"


async def test_unreachable_ml_is_down(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    mock = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    _app(platform_client).state.http = mock
    try:
        components = await _components(platform_client, headers)
    finally:
        await mock.aclose()
    assert components["ml"]["status"] == "down"


async def test_mfa_and_smtp_reasons_in_development(platform_client, platform_operator_headers):
    _, headers = await platform_operator_headers()
    components = await _components(platform_client, headers)
    assert components["mfa"] == {
        **components["mfa"],
        "status": "degraded",
        "reason": "Not enforced. Not applicable in development",
    }
    assert components["smtp"]["status"] == "not_configured"
    assert components["smtp"]["reason"] == "Email is not configured; invites show a link instead"
    assert components["scheduler_role"]["status"] == "not_configured"
    assert components["api"]["status"] == "ok"


async def test_fleet_api_without_rows_is_down(
    platform_client, platform_operator_headers, db_session
):
    _, headers = await platform_operator_headers()
    await _clear_recent_metrics(db_session, 15)
    components = await _components(platform_client, headers)
    assert components["fleet_api"]["status"] == "down"
    assert components["fleet_api"]["reason"] == FLEET_EMPTY


async def test_slow_fleet_api_is_degraded(platform_client, platform_operator_headers, db_session):
    _, headers = await platform_operator_headers()
    await _clear_recent_metrics(db_session, 15)
    await _metric_row(
        db_session, minutes_ago=3, group="forecasts", buckets=[0, 0, 0, 0, 0, 0, 10, 0, 0]
    )
    components = await _components(platform_client, headers)
    assert components["fleet_api"]["status"] == "degraded"
    assert "p95" in components["fleet_api"]["reason"]


async def test_read_role_off_reports_the_reason(client, operator_headers):
    _, headers = await operator_headers()
    components = await _components(client, headers)
    assert components["platform_read"]["status"] == "not_configured"
    assert components["platform_read"]["reason"] == "PLATFORM_DATABASE_URL is not configured"
    assert components["fleet_api"]["status"] == "not_configured"


async def test_api_metrics_merge_steps_and_skip_empty_ones(
    platform_client, platform_operator_headers, db_session
):
    _, headers = await platform_operator_headers()
    await _clear_recent_metrics(db_session, 60)
    await _metric_row(db_session, minutes_ago=10, group="skus", buckets=[4, 0, 0, 0, 0, 0, 0, 0, 0])
    await _metric_row(
        db_session, minutes_ago=10, group="forecasts", buckets=[0, 0, 2, 0, 0, 0, 0, 0, 0], e5=1
    )
    await _metric_row(db_session, minutes_ago=5, group="skus", buckets=[1, 0, 0, 0, 0, 0, 0, 0, 0])

    response = await platform_client.get("/api/v1/admin/metrics/api?window=1h", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["window"] == "1h"
    assert body["step_minutes"] == 1
    assert body["estimated"] is True
    assert body["observed_at"]
    assert [p["requests"] for p in body["points"]] == [6, 1]
    assert body["points"][0]["errors_5xx_rate"] == 1 / 6
    assert {g["route_group"]: g["requests"] for g in body["by_group"]} == {
        "skus": 5,
        "forecasts": 2,
    }

    bad = await platform_client.get("/api/v1/admin/metrics/api?window=2h", headers=headers)
    assert bad.status_code == 422


async def test_api_metrics_without_the_read_role_is_503(client, operator_headers):
    _, headers = await operator_headers()
    response = await client.get("/api/v1/admin/metrics/api?window=24h", headers=headers)
    assert response.status_code == 503
    assert response.json()["reason"]
