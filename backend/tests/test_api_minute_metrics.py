"""Fleet API minute metrics: counters per (minute, route group), flushed late (spec §11.2)."""

from __future__ import annotations

import re
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from starlette.requests import Request
from starlette.responses import Response

from app.middleware import api_minute_metrics
from app.middleware.api_minute_metrics import (
    ApiMinuteMetricsMiddleware,
    bucket_index,
    estimate_percentile,
    maybe_prune,
    prune,
    route_group,
)


async def _unused_app(scope, receive, send):  # pragma: no cover - driven through dispatch
    raise AssertionError("the middleware is driven through dispatch")


def _request(path: str) -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": [],
        }
    )


def _answer(status: int):
    async def _call_next(_request: Request) -> Response:
        return Response(status_code=status)

    return _call_next


def test_bucket_bounds_are_inclusive_upper_bounds():
    assert [bucket_index(v) for v in (0, 25, 25.1, 5000, 5000.1)] == [0, 0, 1, 7, 8]


def test_route_group_never_carries_ids_or_raw_paths():
    assert route_group("/api/v1/skus/123e4567-e89b-12d3-a456-426614174000") == "skus"
    assert route_group("/api/v1/Buying Sheet/x") == "other"
    assert route_group("/api/v1/" + "a" * 41) == "other"
    assert route_group("/health") is None


def test_percentile_interpolates_and_handles_empty():
    assert estimate_percentile([0] * 9, 0.95) is None
    assert estimate_percentile([0, 0, 10, 0, 0, 0, 0, 0, 0], 0.5) == pytest.approx(75.0)
    assert estimate_percentile([0] * 8 + [3], 0.95) == 5000.0


async def test_counts_flush_after_the_minute_closes(db_session, app_role_db):
    day = (datetime.now(UTC) - timedelta(days=1)).date()
    start = datetime(day.year, day.month, day.day, 10, 0, 10, tzinfo=UTC)
    clock = {"now": start}
    mw = ApiMinuteMetricsMiddleware(app=_unused_app, clock=lambda: clock["now"])
    for status in (200, 404, 500):
        await mw.dispatch(_request("/api/v1/skus"), _answer(status))

    assert await mw.flush_closed(app_role_db, start.replace(minute=1, second=4)) == 0
    assert await mw.flush_closed(app_role_db, start.replace(minute=1, second=6)) == 1

    row = (
        await db_session.execute(
            text(
                "SELECT instance_id, requests, errors_4xx, errors_5xx, "
                "cardinality(latency_buckets) AS n FROM platform_api_minute_metrics "
                "WHERE minute = :m AND route_group = 'skus'"
            ),
            {"m": start.replace(second=0)},
        )
    ).one()
    assert (row.requests, row.errors_4xx, row.errors_5xx, row.n) == (3, 1, 1, 9)
    assert re.fullmatch(r"^.+:\d+$", row.instance_id)


async def test_an_exception_counts_as_a_5xx_and_is_reraised():
    now = datetime(2026, 1, 1, 10, 0, 10, tzinfo=UTC)
    mw = ApiMinuteMetricsMiddleware(app=_unused_app, clock=lambda: now)

    async def _boom(_request: Request) -> Response:
        raise RuntimeError("handler failed")

    with pytest.raises(RuntimeError):
        await mw.dispatch(_request("/api/v1/forecasts"), _boom)
    counter = mw._counts[(now.replace(second=0), "forecasts")]
    assert (counter.requests, counter.errors_5xx) == (1, 1)


async def test_flush_failure_never_raises():
    now = datetime(2026, 1, 1, 10, 0, 10, tzinfo=UTC)
    mw = ApiMinuteMetricsMiddleware(app=_unused_app, clock=lambda: now)
    await mw.dispatch(_request("/api/v1/skus"), _answer(200))

    class _BrokenDb:
        @asynccontextmanager
        async def session(self, tenant_id=None):
            raise ConnectionError("database is down")
            yield  # pragma: no cover

    assert await mw.flush_closed(_BrokenDb(), now + timedelta(minutes=5)) == 0
    assert mw._counts == {}


async def test_prune_keeps_recent_rows(db_session, app_role_db):
    await prune(app_role_db, 14)  # clear old rows other tests left behind
    instance = f"prune-test-{uuid.uuid4().hex[:8]}"
    for age_days in (20, 1):
        await db_session.execute(
            text(
                "INSERT INTO platform_api_minute_metrics (minute, instance_id, route_group, "
                "requests, errors_4xx, errors_5xx, latency_buckets) VALUES "
                "(date_trunc('minute', now() - make_interval(days => :age)), :i, 'skus', 1, 0, 0, "
                "ARRAY[1,0,0,0,0,0,0,0,0])"
            ),
            {"age": age_days, "i": instance},
        )
    await db_session.commit()

    assert await prune(app_role_db, 14) == 1
    remaining = await db_session.scalar(
        text("SELECT count(*) FROM platform_api_minute_metrics WHERE instance_id = :i"),
        {"i": instance},
    )
    assert remaining == 1


async def test_maybe_prune_runs_hourly(monkeypatch):
    calls: list[int] = []

    async def _fake_prune(_db, days: int) -> int:
        calls.append(days)
        return 0

    monkeypatch.setattr(api_minute_metrics, "prune", _fake_prune)
    assert await maybe_prune(object(), days=14, last_tick=0.0, now=3599.0) == 0.0
    assert calls == []
    assert await maybe_prune(object(), days=14, last_tick=0.0, now=3600.0) == 3600.0
    assert calls == [14]


def test_app_mounts_the_middleware_outside_tenant_context():
    from app.main import create_app
    from app.middleware.tenant_context import TenantContextMiddleware
    from app.middleware.usage_metering import UsageMeteringMiddleware

    order = [m.cls for m in create_app().user_middleware]  # outermost first
    metrics = order.index(ApiMinuteMetricsMiddleware)
    assert order[metrics + 1] is UsageMeteringMiddleware
    assert metrics < order.index(TenantContextMiddleware)


def test_unmounted_paths_are_bounded():
    from app.core.observability import _resolve_route_template

    request = _request("/api/v1/random-prefix")
    assert _resolve_route_template(request) == "__unmatched__"
    assert route_group(request.url.path) == "other"


def test_otlp_defaults_to_tls():
    from pathlib import Path

    from app.config import Settings

    assert Settings.model_fields["otlp_insecure"].default is False
    assert "--extra otel" in (Path(__file__).parents[1] / "Dockerfile").read_text()
