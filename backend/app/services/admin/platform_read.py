"""The only gateway to the cross-tenant platform read role (spec §5.4).

Every call needs a PlatformPrincipal, runs one reviewed sanket_platform_*
function in a READ ONLY transaction, and returns when it was observed.
Results are cached per process for 60 seconds.
"""

from __future__ import annotations

import asyncio
import time
import weakref
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Final

from fastapi import HTTPException
from sqlalchemy import text

from app.core.platform_authz import PlatformPrincipal

CACHE_TTL_S: Final = 60.0
_CACHE_MAX: Final = 256


@dataclass(frozen=True)
class ReadFunction:
    sql: str
    params: tuple[str, ...]


FUNCTIONS: Final[dict[str, ReadFunction]] = {
    "tenants": ReadFunction("SELECT * FROM public.sanket_platform_tenants()", ()),
    "tenant_stats": ReadFunction("SELECT * FROM public.sanket_platform_tenant_stats()", ()),
    "subscriptions": ReadFunction("SELECT * FROM public.sanket_platform_subscriptions()", ()),
    "users": ReadFunction(
        "SELECT * FROM public.sanket_platform_users(:query, :tenant, :role, :active, :limit, :offset)",
        ("query", "tenant", "role", "active", "limit", "offset"),
    ),
    "integrations": ReadFunction("SELECT * FROM public.sanket_platform_integrations()", ()),
    "search": ReadFunction("SELECT * FROM public.sanket_platform_search(:query)", ("query",)),
    "customer_actions": ReadFunction(
        "SELECT * FROM public.sanket_platform_customer_actions(:limit)", ("limit",)
    ),
    "audit_events": ReadFunction(
        "SELECT * FROM public.sanket_platform_audit_events(:actor, :action, :tenant, :outcome, "
        ":from_at, :to_at, :limit, :offset)",
        ("actor", "action", "tenant", "outcome", "from_at", "to_at", "limit", "offset"),
    ),
    "jobs": ReadFunction(
        "SELECT * FROM public.sanket_platform_jobs(:since, :limit)", ("since", "limit")
    ),
    "models": ReadFunction("SELECT * FROM public.sanket_platform_models()", ()),
    "usage": ReadFunction("SELECT * FROM public.sanket_platform_usage()", ()),
    "module_usage": ReadFunction(
        "SELECT * FROM public.sanket_platform_module_usage(:days)", ("days",)
    ),
    "api_metrics": ReadFunction(
        "SELECT * FROM public.sanket_platform_api_metrics(:from_at, :to_at)", ("from_at", "to_at")
    ),
}


class PlatformReadUnavailable(HTTPException):
    """503: cross-customer views are off until a safe read role is configured."""

    def __init__(self, reason: str) -> None:
        super().__init__(
            status_code=503,
            detail="Cross-customer views need PLATFORM_DATABASE_URL with a safe read-only role",
        )
        self.reason = reason


@dataclass(frozen=True)
class PlatformResult:
    rows: list[dict[str, Any]]
    observed_at: datetime


_cache: OrderedDict[tuple[str, tuple[tuple[str, str], ...]], tuple[float, PlatformResult]] = (
    OrderedDict()
)
_semaphores: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore] = (
    weakref.WeakKeyDictionary()
)
_MAX_CONCURRENT_READS = 2


def _loop_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    sem = _semaphores.get(loop)
    if sem is None:
        sem = asyncio.Semaphore(_MAX_CONCURRENT_READS)
        _semaphores[loop] = sem
    return sem


def clear_cache() -> None:
    _cache.clear()


async def execute_read_only(engine, sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    async with engine.begin() as conn:
        await conn.execute(text("SET TRANSACTION READ ONLY"))
        # Transaction pooling cannot rely on startup parameters.
        await conn.execute(text("SELECT set_config('statement_timeout', '15s', true)"))
        await conn.execute(
            text("SELECT set_config('idle_in_transaction_session_timeout', '60s', true)")
        )
        return [dict(row) for row in (await conn.execute(text(sql), params)).mappings()]


async def call(
    request,
    principal: PlatformPrincipal,
    name: str,
    *,
    max_age_s: float = CACHE_TTL_S,
    **params: Any,
) -> PlatformResult:
    """Run one reviewed function; a cached result older than ``max_age_s`` is read again."""
    if not isinstance(principal, PlatformPrincipal):
        raise TypeError("platform_read requires a verified PlatformPrincipal")
    function = FUNCTIONS[name]
    if set(params) != set(function.params):
        raise TypeError(f"{name} takes exactly {function.params}")
    problems = getattr(request.app.state, "platform_read_problems", None)
    if problems is None:
        problems = ["the platform read role was not checked at startup"]
    engine = request.app.state.db.platform_engine
    if problems or engine is None:
        raise PlatformReadUnavailable(
            "; ".join(problems) or "PLATFORM_DATABASE_URL is not configured"
        )
    key = (name, tuple(sorted((k, repr(v)) for k, v in params.items())))
    now = time.monotonic()
    hit = _cache.get(key)
    if hit is not None and now - hit[0] < min(max_age_s, CACHE_TTL_S):
        _cache.move_to_end(key)
        return hit[1]
    async with _loop_semaphore():
        result = PlatformResult(
            rows=await execute_read_only(engine, function.sql, params),
            observed_at=datetime.now(UTC),
        )
    _cache[key] = (time.monotonic(), result)
    _cache.move_to_end(key)
    if len(_cache) > _CACHE_MAX:
        _cache.popitem(last=False)
    return result
