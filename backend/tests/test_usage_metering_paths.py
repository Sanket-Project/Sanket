"""Tests for UsageMeteringMiddleware path exemptions (Sub-project D, Task 3)."""

from __future__ import annotations

import uuid

import pytest
from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient

from app.middleware.usage_metering import UsageMeteringMiddleware, is_free_path


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("/", True),
        ("/health", True),
        ("/health/ready", True),
        ("/metrics", True),
        ("/docs", True),
        ("/redoc", True),
        ("/openapi.json", True),
        ("/ws", True),
        ("/ws/stream", True),
        ("/api/v1/forecasts", False),
        ("/api/v1/decisions", False),
        ("/api/v1/billing/usage", False),
    ],
)
def test_is_free_path(path: str, expected: bool) -> None:
    assert is_free_path(path) is expected


@pytest.mark.asyncio
async def test_middleware_meters_api_requests_and_exempts_root() -> None:
    tid = uuid.uuid4()
    inner = FastAPI()

    @inner.get("/{full_path:path}")
    async def catch_all(request: Request, full_path: str) -> dict[str, str]:
        if request.headers.get("x-auth") == "1":
            request.state.tenant_id = tid
        return {"ok": full_path}

    @inner.get("/")
    async def root(request: Request) -> dict[str, str]:
        if request.headers.get("x-auth") == "1":
            request.state.tenant_id = tid
        return {"ok": "root"}

    mw = UsageMeteringMiddleware(inner, flush_every=9999, flush_interval_s=9999.0)

    async with AsyncClient(transport=ASGITransport(app=mw), base_url="http://test") as client:
        for path in ("/api/v1/forecasts", "/api/v1/decisions", "/", "/health", "/health/live", "/ws/s"):
            resp = await client.get(path, headers={"x-auth": "1"})
            assert resp.status_code == 200
        # Unauthenticated API call is never buffered
        resp = await client.get("/api/v1/forecasts")
        assert resp.status_code == 200

    assert mw._buffer.get(tid, 0) == 2
