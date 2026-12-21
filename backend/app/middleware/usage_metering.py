"""Records `api_request` usage events for authenticated customer API requests.

Each request is tagged with its product module (``app.core.modules``) so the
platform console can show adoption. Cheap-path optimization: counts are
batched in memory per (tenant, module) and flushed every N events or T seconds
via a background task, so we don't add a DB round-trip on every request.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from collections import defaultdict
from collections.abc import Awaitable, Callable

import structlog
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.modules import module_for_path
from app.models.billing import MeterKind

log = structlog.get_logger(__name__)

# Paths that should NOT count toward billable API usage. "/" is matched exactly:
# as a prefix it matched every path, so nothing was ever metered.
_FREE_EXACT_PATHS = frozenset({"/"})
_FREE_PATH_PREFIXES = ("/health", "/livez", "/metrics", "/docs", "/redoc", "/openapi.json", "/ws")


def _is_free(path: str) -> bool:
    return path in _FREE_EXACT_PATHS or path.startswith(_FREE_PATH_PREFIXES)


class UsageMeteringMiddleware(BaseHTTPMiddleware):
    """Buffer per-(tenant, module) API request counts, flush periodically."""

    def __init__(
        self,
        app,
        *,
        flush_every: int = 100,
        flush_interval_s: float = 10.0,
    ) -> None:
        super().__init__(app)
        self._buffer: dict[tuple[uuid.UUID, str], int] = defaultdict(int)
        self._tasks: set[asyncio.Task[None]] = set()
        self._lock = asyncio.Lock()
        self._flush_every = flush_every
        self._flush_interval_s = flush_interval_s
        self._last_flush_t = time.monotonic()

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        tenant_id = getattr(request.state, "tenant_id", None)
        path = request.url.path
        if tenant_id is None or _is_free(path):
            return response
        module = module_for_path(path)
        if module is None:
            return response

        async with self._lock:
            self._buffer[(tenant_id, module)] += 1
            total = sum(self._buffer.values())
            elapsed = time.monotonic() - self._last_flush_t

        if total >= self._flush_every or elapsed >= self._flush_interval_s:
            if not self._tasks:
                task = asyncio.create_task(self._flush(request.app))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)
        return response

    async def _flush(self, app) -> None:
        async with self._lock:
            if not self._buffer:
                return
            snapshot = dict(self._buffer)
            self._buffer.clear()
            self._last_flush_t = time.monotonic()

        db = getattr(app.state, "db", None)
        if db is None:
            return
        from app.services.usage import record  # avoid circular import

        for (tid, module), count in snapshot.items():
            try:
                async with db.session(str(tid)) as session:
                    await record(
                        session,
                        tenant_id=tid,
                        meter=MeterKind.api_request,
                        quantity=count,
                        metadata={"batched": True, "module": module},
                    )
            except Exception as exc:
                log.error("usage.flush.failed", error=type(exc).__name__)

    async def drain(self, app) -> None:
        await asyncio.gather(*self._tasks, return_exceptions=True)
        await self._flush(app)
