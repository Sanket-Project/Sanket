"""System health for the platform console (spec 2026-11-27 §10.6).

Every component answers ``ok``, ``degraded``, ``down`` or ``not_configured``
with a one-line reason. Checks run concurrently, each under a 2 s timeout, and
a check that fails is reported as ``down``; the page itself never fails.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

import httpx
from fastapi import Request

from app.config import get_settings
from app.core.observability import REGISTRY
from app.core.platform_authz import PlatformPrincipal
from app.middleware.api_minute_metrics import LATENCY_BOUNDS_MS, estimate_percentile
from app.services.admin import platform_read

ComponentStatus = Literal["ok", "degraded", "down", "not_configured"]
Overall = Literal["ok", "degraded", "down"]

CHECK_TIMEOUT_S: Final = 2.0
QUEUE_DEPTH_LIMIT: Final = 20
DB_SLOW_MS: Final = 500
FLEET_WINDOW: Final = timedelta(minutes=15)
FLEET_P95_LIMIT_MS: Final = 2000.0
FLEET_5XX_LIMIT: Final = 0.02

FORECAST_QUEUE: Final = "arq:queue"
RELEASE_QUEUE: Final = "sanket:release"
LEADER_KEY: Final = "sanket:leader:background-singletons"

# What Database.platform_role_problems answers when PLATFORM_DATABASE_URL is unset.
PLATFORM_READ_UNSET: Final = "PLATFORM_DATABASE_URL is not configured"
REDIS_UNSET: Final = "Redis is not configured; queues run in-process"
SMTP_UNSET: Final = "Email is not configured; invites show a link instead"
MFA_DEV: Final = "Not enforced. Not applicable in development"
FLEET_EMPTY: Final = (
    "No API requests recorded in the last 15 minutes. "
    "The API may be idle, or the metrics writer is failing."
)

HEALTH_KEYS: Final = (
    "api",
    "database",
    "platform_read",
    "redis",
    "ml",
    "forecast_worker",
    "release_worker",
    "scheduler_role",
    "leader_lease",
    "smtp",
    "mfa",
    "fleet_api",
    "this_instance",
)

_NAMES: Final = {
    "api": "API",
    "database": "Database",
    "platform_read": "Platform read role",
    "redis": "Redis",
    "ml": "ML service",
    "forecast_worker": "Forecast worker",
    "release_worker": "Release worker",
    "scheduler_role": "Scheduler role",
    "leader_lease": "Integration leader lease",
    "smtp": "Email (SMTP)",
    "mfa": "Operator MFA",
    "fleet_api": "Fleet API",
    "this_instance": "This API instance",
}

_RANK: Final = {"ok": 0, "not_configured": 0, "degraded": 1, "down": 2}


@dataclass(frozen=True)
class Component:
    key: str
    name: str
    status: ComponentStatus
    reason: str
    latency_ms: int | None
    checked_at: datetime


# What a check returns: status, reason, and the latency it measured (if any).
_Result = tuple[ComponentStatus, str, int | None]


def overall(components: Sequence[Component]) -> Overall:
    """The worst status; a component that is not configured does not count against it."""
    worst = max((_RANK[c.status] for c in components), default=0)
    return ("ok", "degraded", "down")[worst]  # type: ignore[return-value]


def _ms_since(started: float) -> int:
    return round((time.perf_counter() - started) * 1000)


def merged_buckets(rows: Sequence[dict]) -> list[int]:
    """Sum the latency histograms of minute rows."""
    total = [0] * (len(LATENCY_BOUNDS_MS) + 1)
    for row in rows:
        for i, count in enumerate(row["latency_buckets"]):
            total[i] += int(count)
    return total


class _Checks:
    def __init__(self, request: Request, principal: PlatformPrincipal) -> None:
        self.request = request
        self.principal = principal
        self.state = request.app.state
        self.settings = get_settings()

    async def api(self) -> _Result:
        s = self.settings
        sha = s.git_sha if s.git_sha not in ("", "unknown") else "unknown build"
        return "ok", f"Version {s.app_version}, {sha}, {s.app_env}", None

    async def database(self) -> _Result:
        db = self.state.db
        started = time.perf_counter()
        if not await db.healthcheck():
            return "down", "The database did not answer", None
        latency = _ms_since(started)
        problems = await db.tenant_isolation_problems()
        if problems:
            return "down", "Tenant isolation is not enforced: " + "; ".join(problems), latency
        if not await db.check_migration_version():
            return "degraded", "Migrations are behind the code, or could not be checked", latency
        if latency > DB_SLOW_MS:
            return "degraded", f"Slow: {latency} ms to answer (over {DB_SLOW_MS})", latency
        return "ok", "Reachable, migrations at head, row-level security enforced", latency

    def _read_problems(self) -> list[str]:
        problems = getattr(self.state, "platform_read_problems", None)
        return (
            ["the platform read role was not checked at startup"] if problems is None else problems
        )

    async def platform_read(self) -> _Result:
        problems = self._read_problems()
        if problems == [PLATFORM_READ_UNSET]:
            return "not_configured", PLATFORM_READ_UNSET, None
        if problems:
            return "down", "; ".join(problems), None
        return "ok", "The read role can run the reviewed functions and nothing else", None

    def _redis(self):
        return getattr(self.state, "redis", None)

    def _redis_missing(self) -> _Result:
        if self.settings.redis_url:
            return "down", "Redis is configured but did not answer at startup", None
        return "not_configured", REDIS_UNSET, None

    async def redis(self) -> _Result:
        client = self._redis()
        if client is None:
            return self._redis_missing()
        started = time.perf_counter()
        if not await client.ping():
            return "down", "Redis did not answer a ping", None
        return "ok", "Ping answered", _ms_since(started)

    async def _worker(self, queue: str, what: str) -> _Result:
        client = self._redis()
        if client is None:
            return self._redis_missing()
        if not await client.exists(f"{queue}:health-check"):
            return "down", f"No {what} heartbeat in Redis", None
        depth = int(await client.zcard(queue))
        if depth > QUEUE_DEPTH_LIMIT:
            return "degraded", f"{depth} jobs waiting (over {QUEUE_DEPTH_LIMIT})", None
        return "ok", f"Heartbeat present; {depth} jobs waiting", None

    async def forecast_worker(self) -> _Result:
        return await self._worker(FORECAST_QUEUE, "forecast worker")

    async def release_worker(self) -> _Result:
        return await self._worker(RELEASE_QUEUE, "release worker")

    async def leader_lease(self) -> _Result:
        client = self._redis()
        if client is None:
            return self._redis_missing()
        if not await client.exists(LEADER_KEY):
            return "down", "No instance holds the integration leader lease", None
        return "ok", "An instance holds the integration leader lease", None

    async def ml(self) -> _Result:
        http = self.state.http
        base = self.settings.ml_api_url.rstrip("/")

        async def ok(path: str) -> tuple[bool, int]:
            started = time.perf_counter()
            try:
                response = await http.get(f"{base}{path}", timeout=CHECK_TIMEOUT_S)
                return response.status_code == 200, _ms_since(started)
            except httpx.HTTPError:
                return False, _ms_since(started)

        (health, latency), (ready, _) = await asyncio.gather(ok("/health"), ok("/ready"))
        if not health:
            return "down", "The ML service did not answer /health", None
        if not ready:
            return "degraded", "/health answers but /ready does not", latency
        return "ok", "/health and /ready answered", latency

    async def scheduler_role(self) -> _Result:
        problems = await self.state.db.scheduler_role_problems()
        if problems == ["SCHEDULER_DATABASE_URL is not configured"]:
            return "not_configured", problems[0], None
        if problems:
            return "down", "; ".join(problems), None
        return "ok", "Discovery-only role; it can list tenant ids and nothing else", None

    async def smtp(self) -> _Result:
        if not (self.settings.smtp_host and self.settings.smtp_sender):
            return "not_configured", SMTP_UNSET, None
        return "ok", "Host and sender configured (no test send)", None

    async def mfa(self) -> _Result:
        if self.settings.platform_mfa_required:
            return "ok", "Enforced for every operator", None
        if self.settings.is_production:
            return "down", "Not enforced in production", None
        return "degraded", MFA_DEV, None

    async def fleet_api(self) -> _Result:
        problems = self._read_problems()
        if problems:
            return "not_configured", f"Needs the platform read role: {'; '.join(problems)}", None
        now = datetime.now(UTC).replace(second=0, microsecond=0)
        result = await platform_read.call(
            self.request, self.principal, "api_metrics", from_at=now - FLEET_WINDOW, to_at=now
        )
        buckets = merged_buckets(result.rows)
        requests = sum(int(r["requests"]) for r in result.rows)
        if not result.rows or requests == 0:
            return "down", FLEET_EMPTY, None
        errors = sum(int(r["errors_5xx"]) for r in result.rows)
        p95 = estimate_percentile(buckets, 0.95) or 0.0
        rate = errors / requests
        reason = (
            f"p95 {p95:.0f} ms, 5xx {rate:.1%} over the last 15 minutes "
            "(estimated from latency buckets)"
        )
        if p95 > FLEET_P95_LIMIT_MS or rate > FLEET_5XX_LIMIT:
            return "degraded", reason, None
        return "ok", reason, None

    async def this_instance(self) -> _Result:
        if not self.settings.metrics_enabled:
            return "down", "Metrics are disabled on this instance", None
        total = errors = 0
        for metric in REGISTRY.collect():
            if metric.name != "sanket_http_requests":
                continue
            for sample in metric.samples:
                if not sample.name.endswith("_total"):
                    continue
                total += int(sample.value)
                if str(sample.labels.get("status", "")).startswith("5"):
                    errors += int(sample.value)
        return (
            "ok",
            f"{total} requests and {errors} server errors since this API instance started",
            None,
        )


async def _run(key: str, check: Callable[[], Awaitable[_Result]]) -> Component:
    try:
        status, reason, latency = await asyncio.wait_for(check(), CHECK_TIMEOUT_S)
    except Exception as exc:  # a failing check is a finding, never a failed page
        status, reason, latency = "down", f"check failed: {type(exc).__name__}", None
    return Component(key, _NAMES[key], status, reason, latency, datetime.now(UTC))


async def check_all(request: Request, principal: PlatformPrincipal) -> list[Component]:
    """Every component in ``HEALTH_KEYS`` order; never raises."""
    checks = _Checks(request, principal)
    return list(await asyncio.gather(*(_run(key, getattr(checks, key)) for key in HEALTH_KEYS)))


STEP_MINUTES: Final = {"1h": 1, "24h": 15, "7d": 120}
WINDOW: Final = {"1h": timedelta(hours=1), "24h": timedelta(hours=24), "7d": timedelta(days=7)}
_EPOCH: Final = datetime(1970, 1, 1, tzinfo=UTC)


def _step_start(minute: datetime, step_minutes: int) -> datetime:
    elapsed = int((minute - _EPOCH).total_seconds() // 60)
    return _EPOCH + timedelta(minutes=elapsed - elapsed % step_minutes)


def summarize_api_metrics(rows: Sequence[dict], step_minutes: int) -> tuple[list[dict], list[dict]]:
    """Merge minute rows into steps and route groups; steps without rows are left out."""
    steps: dict[datetime, list[dict]] = {}
    groups: dict[str, list[dict]] = {}
    for row in rows:
        steps.setdefault(_step_start(row["minute"], step_minutes), []).append(row)
        groups.setdefault(row["route_group"], []).append(row)

    points = []
    for start in sorted(steps):
        part = steps[start]
        requests = sum(int(r["requests"]) for r in part)
        if requests == 0:
            continue
        buckets = merged_buckets(part)
        points.append(
            {
                "start": start,
                "requests": requests,
                "errors_5xx_rate": sum(int(r["errors_5xx"]) for r in part) / requests,
                "p50_ms": estimate_percentile(buckets, 0.5),
                "p95_ms": estimate_percentile(buckets, 0.95),
            }
        )
    by_group: list[dict[str, Any]] = [
        {
            "route_group": group,
            "requests": sum(int(r["requests"]) for r in part),
            "errors_5xx": sum(int(r["errors_5xx"]) for r in part),
            "p95_ms": estimate_percentile(merged_buckets(part), 0.95),
        }
        for group, part in groups.items()
    ]
    by_group.sort(key=lambda g: (-int(g["requests"]), str(g["route_group"])))
    return points, by_group


async def api_metrics(request: Request, principal: PlatformPrincipal, window: str) -> dict:
    """Fleet traffic over ``window``; raises PlatformReadUnavailable when the read role is off."""
    step = STEP_MINUTES[window]
    now = _step_start(datetime.now(UTC).replace(second=0, microsecond=0), step)
    result = await platform_read.call(
        request, principal, "api_metrics", from_at=now - WINDOW[window], to_at=now
    )
    points, by_group = summarize_api_metrics(result.rows, step)
    return {
        "window": window,
        "step_minutes": step,
        "points": points,
        "by_group": by_group,
        "estimated": True,
        "observed_at": result.observed_at,
    }
