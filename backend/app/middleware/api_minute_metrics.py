"""Per-minute API request counters for fleet health (spec 2026-11-27 §11.2).

Each instance keeps, per (UTC minute, route group), the request count, the 4xx
and 5xx counts, and a latency histogram. About ``flush_delay_s`` after a minute
closes, one row per group is written to ``platform_api_minute_metrics`` as
``sanket_app`` with no tenant context. Only the first path segment after
``/api/v1/`` is kept: no tenant ids, users or raw paths.

Metrics must never fail a request, so a failed flush is logged and dropped.
"""

from __future__ import annotations

import asyncio
import os
import socket
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Final

import structlog
from fastapi import Request, Response
from sqlalchemy import text
from starlette.middleware.base import BaseHTTPMiddleware

log = structlog.get_logger(__name__)

LATENCY_BOUNDS_MS: Final = (25, 50, 100, 250, 500, 1000, 2500, 5000)
_BUCKETS: Final = len(LATENCY_BOUNDS_MS) + 1  # the last bucket is the overflow
_API_PREFIX: Final = "/api/v1/"
_ROUTE_GROUPS: Final = frozenset(
    "admin agrocenter ai alerts analytics anomaly auth billing buying-sheet communications "
    "data-quality decisions demo-requests electronics export fashion financial forecast "
    "forecasts hardware health industry integrations inventory invites locations management "
    "notifications onboarding pharma planning preferences products release-admin roi "
    "scenarios signals skus team trends webhooks".split()
)
_PRUNE_EVERY_S: Final = 3600.0

_INSERT = text(
    "INSERT INTO platform_api_minute_metrics (minute, instance_id, route_group, requests, "
    "errors_4xx, errors_5xx, latency_buckets) VALUES (:minute, :instance, :group, :requests, "
    ":e4, :e5, :buckets)"
)


def bucket_index(ms: float) -> int:
    """The histogram bucket for a latency; each bound is an inclusive upper bound."""
    for i, bound in enumerate(LATENCY_BOUNDS_MS):
        if ms <= bound:
            return i
    return len(LATENCY_BOUNDS_MS)


def route_group(path: str) -> str | None:
    """The first segment after ``/api/v1/``, or ``"other"``; ``None`` outside the API."""
    if not path.startswith(_API_PREFIX):
        return None
    segment = path[len(_API_PREFIX) :].split("/", 1)[0]
    return segment if segment in _ROUTE_GROUPS else "other"


def estimate_percentile(buckets: Sequence[int], q: float) -> float | None:
    """The q-th latency in ms, interpolated linearly inside its bucket.

    The overflow bucket has no upper bound, so a percentile landing there is
    reported as the last bound, 5000 ms. ``None`` when there were no requests.
    """
    total = sum(buckets)
    if total == 0:
        return None
    rank = q * total
    seen = 0
    for i, count in enumerate(buckets):
        if count and seen + count >= rank:
            if i >= len(LATENCY_BOUNDS_MS):
                return float(LATENCY_BOUNDS_MS[-1])
            lower = 0 if i == 0 else LATENCY_BOUNDS_MS[i - 1]
            upper = LATENCY_BOUNDS_MS[i]
            return lower + (rank - seen) / count * (upper - lower)
        seen += count
    return float(LATENCY_BOUNDS_MS[-1])


def _utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass
class _Counter:
    requests: int = 0
    errors_4xx: int = 0
    errors_5xx: int = 0
    buckets: list[int] = field(default_factory=lambda: [0] * _BUCKETS)


class ApiMinuteMetricsMiddleware(BaseHTTPMiddleware):
    """Count API requests per (minute, route group) and flush closed minutes."""

    def __init__(
        self,
        app,
        *,
        instance_id: str | None = None,
        flush_delay_s: float = 5.0,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        super().__init__(app)
        self._instance_id = instance_id or f"{socket.gethostname()}:{os.getpid()}"
        self._flush_delay = timedelta(seconds=flush_delay_s)
        self._clock = clock
        self._counts: dict[tuple[datetime, str], _Counter] = {}
        self._tasks: set[asyncio.Task[Any]] = set()
        self._flushing = False

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        group = route_group(request.url.path)
        if group is None:
            return await call_next(request)
        started = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            self._record(group, 500, (time.perf_counter() - started) * 1000)
            raise
        self._record(group, response.status_code, (time.perf_counter() - started) * 1000)
        self._maybe_flush(request)
        return response

    def _record(self, group: str, status: int, ms: float) -> None:
        minute = self._clock().replace(second=0, microsecond=0)
        counter = self._counts.setdefault((minute, group), _Counter())
        counter.requests += 1
        if 400 <= status < 500:
            counter.errors_4xx += 1
        elif status >= 500:
            counter.errors_5xx += 1
        counter.buckets[bucket_index(ms)] += 1

    def _closed(self, now: datetime) -> list[tuple[datetime, str]]:
        due = now - timedelta(seconds=60) - self._flush_delay
        return [key for key in self._counts if key[0] <= due]

    def _maybe_flush(self, request: Request) -> None:
        if self._flushing or not self._closed(self._clock()):
            return
        app = request.scope.get("app")
        db = getattr(getattr(app, "state", None), "db", None)
        if db is None:
            return
        task = asyncio.create_task(self.flush_closed(db, self._clock()))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def drain(self, app) -> None:
        await asyncio.gather(*self._tasks, return_exceptions=True)
        await self.flush_closed(
            app.state.db, self._clock() + self._flush_delay + timedelta(minutes=1)
        )

    async def flush_closed(self, db, now: datetime) -> int:
        """Write every closed minute; never raises, and drops minutes it could not write."""
        keys = self._closed(now)
        if not keys:
            return 0
        rows = [(key, self._counts.pop(key)) for key in keys]
        self._flushing = True
        try:
            async with db.session() as session:
                for (minute, group), counter in rows:
                    await session.execute(
                        _INSERT,
                        {
                            "minute": minute,
                            "instance": self._instance_id,
                            "group": group,
                            "requests": counter.requests,
                            "e4": counter.errors_4xx,
                            "e5": counter.errors_5xx,
                            "buckets": counter.buckets,
                        },
                    )
            return len(rows)
        except Exception as exc:
            log.error("api_metrics.flush.failed", error=type(exc).__name__, minutes=len(rows))
            return 0
        finally:
            self._flushing = False


async def prune(db, days: int) -> int:
    """Delete minute rows older than ``days``; returns the rows deleted."""
    async with db.session() as session:
        deleted = await session.scalar(
            text("SELECT sanket_platform_prune_api_metrics(:days)"), {"days": days}
        )
    return int(deleted or 0)


async def maybe_prune(db, *, days: int, last_tick: float, now: float) -> float:
    """Prune at most once an hour; returns the tick to pass next time."""
    if now - last_tick < _PRUNE_EVERY_S:
        return last_tick
    try:
        await prune(db, days)
    except Exception as exc:
        log.error("api_metrics.prune.failed", error=type(exc).__name__)
    return now
