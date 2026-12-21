"""Tests for the rate-limit middleware after the single-round-trip refactor.

A fake Redis reproduces the atomic Lua contract (allowed → 0, limited → ttl) and
counts script invocations, so we can assert both correct enforcement and that
exactly ONE Redis round trip happens per request (the point of the refactor).
"""

from __future__ import annotations

import uuid

from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient

from app.middleware.rate_limit import RateLimitMiddleware


class FakeScript:
    """Stand-in for redis.asyncio's AsyncScript — mimics the rate-limit Lua."""

    def __init__(self, redis: FakeRedisRL) -> None:
        self._redis = redis

    async def __call__(self, keys, args):
        self._redis.calls += 1
        key = keys[0]
        window, limit = int(args[0]), int(args[1])
        count = self._redis.counters.get(key, 0) + 1
        self._redis.counters[key] = count
        if count > limit:
            return max(1, window)  # remaining TTL → Retry-After
        return 0  # allowed


class FakeRedisRL:
    def __init__(self) -> None:
        self.counters: dict[str, int] = {}
        self.calls = 0
        self.scripts_registered = 0

    def register_script(self, lua):
        self.scripts_registered += 1
        return FakeScript(self)


class RaisingRedis:
    """Redis whose script always errors — exercises the fail-open path."""

    def register_script(self, lua):
        async def _boom(keys, args):
            raise ConnectionError("redis down")
        return _boom


def _make_app(redis, per_minute=3) -> FastAPI:
    app = FastAPI()
    app.add_middleware(
        RateLimitMiddleware,
        ip_only=True,
        per_minute=per_minute,
        trusted_proxy_count=0,
    )
    app.state.redis = redis

    @app.get("/api/v1/ping")
    async def ping():
        return {"pong": True}

    return app


async def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def test_redis_limits_after_threshold_one_roundtrip_each():
    redis = FakeRedisRL()
    app = _make_app(redis, per_minute=3)
    async with await _client(app) as ac:
        statuses = [(await ac.get("/api/v1/ping")).status_code for _ in range(4)]

    assert statuses == [200, 200, 200, 429]
    # Exactly one script call per request — the refactor's whole point.
    assert redis.calls == 4
    assert redis.scripts_registered == 1  # script registered once, reused


async def test_retry_after_header_present_when_limited():
    app = _make_app(FakeRedisRL(), per_minute=1)
    async with await _client(app) as ac:
        await ac.get("/api/v1/ping")
        blocked = await ac.get("/api/v1/ping")
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) >= 1


async def test_fail_open_when_redis_errors():
    app = _make_app(RaisingRedis(), per_minute=1)
    async with await _client(app) as ac:
        # Even past the limit, a Redis error must allow the request through.
        r1 = await ac.get("/api/v1/ping")
        r2 = await ac.get("/api/v1/ping")
    assert r1.status_code == 200
    assert r2.status_code == 200


async def test_in_process_fallback_limits_without_redis():
    app = _make_app(None, per_minute=2)
    async with await _client(app) as ac:
        statuses = [(await ac.get("/api/v1/ping")).status_code for _ in range(3)]
    assert statuses[:2] == [200, 200]
    assert statuses[2] == 429


async def test_non_api_paths_are_not_limited():
    app = _make_app(FakeRedisRL(), per_minute=1)

    @app.get("/health")
    async def health():
        return {"status": "ok"}

    async with await _client(app) as ac:
        for _ in range(5):
            assert (await ac.get("/health")).status_code == 200


def _make_app_user_rl(redis, per_user_per_minute=2, heavy_per_minute=1, heavy_fail_closed=True) -> FastAPI:
    app = FastAPI()

    app.add_middleware(
        RateLimitMiddleware,
        ip_only=False,
        per_user_per_minute=per_user_per_minute,
        heavy_per_minute=heavy_per_minute,
        heavy_fail_closed=heavy_fail_closed,
    )

    @app.middleware("http")
    async def fake_tenant_context(request: Request, call_next):
        request.state.user_id = uuid.UUID("11111111-1111-1111-1111-111111111111")
        return await call_next(request)

    app.state.redis = redis

    @app.get("/api/v1/ping")
    async def ping():
        return {"pong": True}

    @app.get("/api/v1/forecasts")
    async def forecasts():
        return {"forecast": []}

    return app


async def test_user_limits_after_threshold():
    redis = FakeRedisRL()
    app = _make_app_user_rl(redis, per_user_per_minute=2)
    async with await _client(app) as ac:
        statuses = [(await ac.get("/api/v1/ping")).status_code for _ in range(3)]
    assert statuses == [200, 200, 429]
    # One script call for checking user limit on each request
    assert redis.calls == 3


async def test_heavy_endpoint_limits():
    redis = FakeRedisRL()
    # High user limit (10) but low heavy endpoint limit (1)
    app = _make_app_user_rl(redis, per_user_per_minute=10, heavy_per_minute=1)
    async with await _client(app) as ac:
        # First call: allowed
        r1 = await ac.get("/api/v1/forecasts")
        assert r1.status_code == 200
        # Second call: heavy limit exceeded
        r2 = await ac.get("/api/v1/forecasts")
        assert r2.status_code == 429


async def test_heavy_endpoint_fail_closed_and_user_fail_open():
    app = _make_app_user_rl(RaisingRedis(), per_user_per_minute=1, heavy_per_minute=1, heavy_fail_closed=True)
    async with await _client(app) as ac:
        # User limit check fails open -> returns 200
        r_ping = await ac.get("/api/v1/ping")
        assert r_ping.status_code == 200

        # Heavy limit check fails closed -> returns 503
        r_forecast = await ac.get("/api/v1/forecasts")
        assert r_forecast.status_code == 503


# ── Auth-write bucket (production remediation 2026-12-15, P2-11) ─────────────


def _make_auth_app(redis, auth_write_per_minute=2) -> FastAPI:
    app = FastAPI()
    app.add_middleware(
        RateLimitMiddleware,
        ip_only=True,
        per_minute=600,
        auth_write_per_minute=auth_write_per_minute,
        trusted_proxy_count=0,
    )
    app.state.redis = redis

    @app.post("/api/v1/auth/signup")
    async def signup():
        return {"ok": True}

    @app.post("/api/v1/auth/accept-invite")
    async def accept_invite():
        return {"ok": True}

    @app.get("/api/v1/auth/config")
    async def config():
        return {"ok": True}

    return app


async def test_auth_write_bucket_limits_signup_per_ip():
    app = _make_auth_app(FakeRedisRL(), auth_write_per_minute=2)
    async with await _client(app) as ac:
        statuses = [(await ac.post("/api/v1/auth/signup")).status_code for _ in range(3)]
        blocked = await ac.post("/api/v1/auth/accept-invite")
        reads = [(await ac.get("/api/v1/auth/config")).status_code for _ in range(5)]

    assert statuses == [200, 200, 429]
    assert blocked.status_code == 429  # one shared bucket for every auth write
    assert int(blocked.headers["Retry-After"]) >= 1
    assert reads == [200] * 5


async def test_auth_write_bucket_limits_without_redis():
    app = _make_auth_app(None, auth_write_per_minute=2)
    async with await _client(app) as ac:
        statuses = [(await ac.post("/api/v1/auth/signup")).status_code for _ in range(3)]

    assert statuses == [200, 200, 429]


def test_auth_write_limit_is_wired_into_the_app():
    from app.config import get_settings
    from app.main import create_app

    get_settings.cache_clear()
    app = create_app()
    ip_gates = [
        m for m in app.user_middleware
        if m.cls is RateLimitMiddleware and m.kwargs.get("ip_only") is True
    ]

    assert len(ip_gates) == 1
    assert ip_gates[0].kwargs["auth_write_per_minute"] == get_settings().rate_limit_auth_write_per_minute
    assert get_settings().rate_limit_auth_write_per_minute == 10


async def test_auth_write_bucket_stays_limited_when_redis_errors():
    """Unlike the general IP gate, account creation must not fail open."""
    app = _make_auth_app(RaisingRedis(), auth_write_per_minute=2)
    async with await _client(app) as ac:
        statuses = [(await ac.post("/api/v1/auth/signup")).status_code for _ in range(3)]

    assert statuses == [200, 200, 429]


async def test_required_redis_missing_at_boot():
    app = _make_app_user_rl(None)
    app.state.redis_required = True
    async with await _client(app) as ac:
        assert (await ac.get("/api/v1/forecasts")).status_code == 503
        app.state.redis = FakeRedisRL()
        assert (await ac.get("/api/v1/forecasts")).status_code == 200


def test_memory_bucket_cap():
    from app.middleware.rate_limit import _InProcessBucket
    limiter = _InProcessBucket(1, 1, max_keys=2)
    for key in "abbaac":
        limiter.is_limited(key)
    assert set(limiter._buckets) == {"a","c"}
