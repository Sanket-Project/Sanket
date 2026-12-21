from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx


async def test_retry_transient_forecast_errors():
    from app.services.persisted_forecasts import post_forecast

    post = AsyncMock(
        side_effect=[httpx.ConnectError("offline"), httpx.Response(503), httpx.Response(200)]
    )
    assert (
        await post_forecast(SimpleNamespace(post=post), "https://example.invalid")
    ).status_code == 200
    assert post.await_count == 3


async def test_shutdown_closes_publisher(monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "redis_url", "redis://example.invalid:6379/0")
    from app.workers.forecast_worker import shutdown

    ctx = {key: AsyncMock() for key in ["ai", "http", "db", "realtime"]}
    await shutdown(ctx)
    ctx["realtime"].shutdown.assert_awaited_once()


def test_persistence_uses_bounded_batches():
    service = Path(__file__).parents[1] / "app/services/hybrid_forecast.py"
    source = service.read_text()
    assert "insert(ForecastResult)" in source
    assert "await session.commit()" not in source


async def test_meter_shutdown_drains_around_failing_tenant():
    from contextlib import asynccontextmanager

    from app.middleware.api_minute_metrics import ApiMinuteMetricsMiddleware
    from app.middleware.usage_metering import UsageMeteringMiddleware

    visits = []

    @asynccontextmanager
    async def session(tid):
        visits.append(tid)
        if len(visits) == 1:
            raise ConnectionError
        yield AsyncMock()

    app = SimpleNamespace(state=SimpleNamespace(db=SimpleNamespace(session=session)))
    usage = UsageMeteringMiddleware(app)
    usage._buffer.update({("one", "sku"): 1, ("two", "sku"): 1})
    await usage.drain(app)
    assert visits == ["one", "two"]
    await ApiMinuteMetricsMiddleware(app).drain(app)
