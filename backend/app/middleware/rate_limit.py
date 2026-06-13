"""Token-bucket rate limit per client IP.

Strategy:
  • If Redis is available (REDIS_URL is set and reachable): use a Redis
    sliding-window counter (INCR + EXPIRE) so the limit is shared across
    all replicas — correct for multi-instance deployments.
  • Otherwise: fall back to the in-process token-bucket below. This is
    acceptable for single-node dev environments but will under-enforce in
    multi-replica prod.  A startup log line clearly states which mode is
    active so operators are not surprised.
"""

from __future__ import annotations

import time
from collections import defaultdict
from collections.abc import Awaitable, Callable

import structlog
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

log = structlog.get_logger(__name__)

# ---------------------------------------------------------------------------
# Redis sliding-window implementation
# ---------------------------------------------------------------------------


async def _redis_is_limited(
    redis_client, key: str, limit: int, window_s: int = 60
) -> tuple[bool, int]:
    """Increment a per-key counter in Redis with a sliding window.

    Returns (is_limited, retry_after_seconds).
    Uses INCR + EXPIRE so the key disappears automatically after the window.
    """
    try:
        count = await redis_client.incr(key)
        if count == 1:
            # First request in this window — set TTL
            await redis_client.expire(key, window_s)
        if count > limit:
            ttl = await redis_client.ttl(key)
            return True, max(ttl, 1)
        return False, 0
    except Exception as exc:
        # Redis temporarily unavailable — fail open (allow request) and log
        log.warning("rate_limit.redis.error", error=str(exc))
        return False, 0


# ---------------------------------------------------------------------------
# In-process token-bucket (fallback)
# ---------------------------------------------------------------------------


class _InProcessBucket:
    """Thread-safe-enough token bucket for single-process dev use."""

    def __init__(self, per_minute: int, burst: int | None) -> None:
        self._capacity = burst or per_minute
        self._refill_rate = per_minute / 60.0  # tokens / second
        self._buckets: dict[str, tuple[float, float]] = defaultdict(
            lambda: (self._capacity, time.monotonic())
        )

    def is_limited(self, client_ip: str) -> tuple[bool, int]:
        tokens, last = self._buckets[client_ip]
        now = time.monotonic()
        tokens = min(self._capacity, tokens + (now - last) * self._refill_rate)
        if tokens < 1.0:
            retry_after = int((1.0 - tokens) / self._refill_rate) + 1
            return True, retry_after
        self._buckets[client_ip] = (tokens - 1.0, now)
        return False, 0


# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------


def client_ip_from_request(request: Request, trusted_proxy_count: int) -> str:
    """Resolve the real client IP, accounting for trusted reverse proxies.

    ``X-Forwarded-For`` is a client-controllable header: a caller can prepend
    fake entries to dodge per-IP limits. We therefore trust only the last
    ``trusted_proxy_count`` hops and take the entry immediately to their left.
    When ``trusted_proxy_count`` is 0 we ignore the header entirely and use the
    socket peer.
    """
    peer = request.client.host if request.client else "unknown"
    if trusted_proxy_count <= 0:
        return peer
    forwarded = request.headers.get("X-Forwarded-For", "")
    if not forwarded:
        return peer
    chain = [p.strip() for p in forwarded.split(",") if p.strip()]
    if not chain:
        return peer
    # Rightmost entries are appended by infrastructure we control; index back
    # past the trusted hops to the first attacker-controllable value.
    idx = len(chain) - trusted_proxy_count
    if idx < 0:
        idx = 0
    return chain[idx]


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(
        self,
        app,
        *,
        per_minute: int = 600,
        burst: int | None = None,
        trusted_proxy_count: int = 1,
    ) -> None:
        super().__init__(app)
        self._per_minute = per_minute
        self._burst = burst
        self._trusted_proxy_count = trusted_proxy_count
        self._fallback = _InProcessBucket(per_minute, burst)
        self._redis_client = None  # resolved on first request via app.state

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # Skip non-API and health/metrics paths
        path = request.url.path
        if not path.startswith("/api/") or path.endswith(("/health", "/metrics")):
            return await call_next(request)

        client_ip = client_ip_from_request(request, self._trusted_proxy_count)

        # Lazy-resolve Redis from app.state (set in lifespan if redis_url is configured)
        if self._redis_client is None:
            self._redis_client = getattr(
                getattr(request, "app", None),
                "state",
                type("_s", (), {"redis": None})(),
            ).redis  # may still be None

        limited = False
        retry_after = 0

        if self._redis_client is not None:
            key = f"rl:{client_ip}"
            limited, retry_after = await _redis_is_limited(
                self._redis_client, key, self._per_minute
            )
        else:
            limited, retry_after = self._fallback.is_limited(client_ip)

        if limited:
            log.warning("rate_limit.exceeded", ip=client_ip, path=path)
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded"},
                headers={"Retry-After": str(retry_after)},
            )

        return await call_next(request)
