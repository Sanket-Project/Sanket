"""Request size cap (production remediation 2026-12-15, P2-1).

The app read whole multipart bodies before its own 20 MB per-file check, and
nginx in front of it refused anything over its 1 MB default. One cap now
applies before the body is read, and the proxies in front allow just above it
so the app's own JSON 413 is what callers see.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, File, Request, UploadFile
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.middleware.body_limit import BodyLimitMiddleware

REPO = Path(__file__).resolve().parents[2]


class _Payload(BaseModel):
    text: str


def _app(max_bytes: int = 100) -> tuple[FastAPI, list[int]]:
    app = FastAPI()
    app.add_middleware(BodyLimitMiddleware, max_bytes=max_bytes)
    seen: list[int] = []

    @app.post("/api/v1/echo")
    async def echo(request: Request):
        body = await request.body()
        seen.append(len(body))
        return {"bytes": len(body)}

    @app.post("/api/v1/upload")
    async def upload(file: Annotated[UploadFile, File()]):
        content = await file.read()
        seen.append(len(content))
        return {"bytes": len(content)}

    @app.post("/api/v1/json")
    async def json_body(body: _Payload):
        seen.append(len(body.text))
        return {"bytes": len(body.text)}

    @app.post("/other")
    async def other(request: Request):
        return {"bytes": len(await request.body())}

    return app, seen


async def _client(app: FastAPI) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def test_body_under_cap_passes():
    app, seen = _app(100)
    async with await _client(app) as ac:
        r = await ac.post("/api/v1/echo", content=b"x" * 60)
    assert r.status_code == 200
    assert seen == [60]


async def test_declared_length_over_cap_is_413():
    app, seen = _app(100)
    async with await _client(app) as ac:
        r = await ac.post("/api/v1/echo", content=b"x" * 101)
    assert r.status_code == 413
    assert "too large" in r.json()["detail"].lower()
    assert seen == []  # refused before the handler read anything


async def test_chunked_body_over_cap_is_413():
    async def chunks():
        for _ in range(5):
            yield b"y" * 40  # 200 bytes, no Content-Length

    app, seen = _app(100)
    async with await _client(app) as ac:
        r = await ac.post("/api/v1/echo", content=chunks())
    assert r.status_code == 413
    assert seen == []


async def _chunks(total: int, size: int = 64):
    sent = 0
    while sent < total:
        piece = min(size, total - sent)
        sent += piece
        yield b"a" * piece


async def test_chunked_multipart_upload_over_cap_is_413():
    """FastAPI parses File()/Form() bodies itself and turns any read error into
    400; the cap must still answer 413 on a real upload route."""
    boundary = "xyz"
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\n'
        "Content-Type: text/csv\r\n\r\n"
    ).encode()

    async def body():
        yield head
        async for piece in _chunks(400):
            yield piece
        yield f"\r\n--{boundary}--\r\n".encode()

    app, seen = _app(200)
    async with await _client(app) as ac:
        r = await ac.post(
            "/api/v1/upload",
            content=body(),
            headers={"content-type": f"multipart/form-data; boundary={boundary}"},
        )
    assert r.status_code == 413, r.text
    assert "too large" in r.json()["detail"].lower()
    assert seen == []


async def test_chunked_json_over_cap_is_413():
    async def body():
        yield b'{"text": "'
        async for piece in _chunks(400):
            yield piece
        yield b'"}'

    app, seen = _app(200)
    async with await _client(app) as ac:
        r = await ac.post(
            "/api/v1/json", content=body(), headers={"content-type": "application/json"}
        )
    assert r.status_code == 413, r.text
    assert seen == []


async def test_small_upload_still_works():
    app, seen = _app(10_000)
    async with await _client(app) as ac:
        r = await ac.post("/api/v1/upload", files={"file": ("a.csv", b"sku,qty\nA,1\n")})
    assert r.status_code == 200
    assert seen == [12]


async def test_paths_outside_the_api_are_not_capped():
    app, _ = _app(100)
    async with await _client(app) as ac:
        r = await ac.post("/other", content=b"z" * 500)
    assert r.status_code == 200


# Deferred minor from the 15 Dec review: the 413 lacked X-Request-ID and the
# security headers, because the cap sat outside SecurityHeaders.
async def test_413_echoes_a_safe_request_id_or_makes_one():
    app, _ = _app(100)
    async with await _client(app) as ac:
        echoed = await ac.post("/api/v1/echo", content=b"x" * 101, headers={"X-Request-ID": "req-123.a_b"})
        made = await ac.post("/api/v1/echo", content=b"x" * 101)
        unsafe = await ac.post("/api/v1/echo", content=b"x" * 101, headers={"X-Request-ID": "bad id\r"})
    assert echoed.status_code == made.status_code == unsafe.status_code == 413
    assert echoed.headers["x-request-id"] == "req-123.a_b"
    assert re.fullmatch(r"[0-9a-f-]{36}", made.headers["x-request-id"])
    assert re.fullmatch(r"[0-9a-f-]{36}", unsafe.headers["x-request-id"])


async def test_413_carries_the_security_headers_in_the_app_order():
    from app.middleware.security_headers import SecurityHeadersMiddleware

    app, _ = _app(100)  # BodyLimit added first, so SecurityHeaders wraps it
    app.add_middleware(SecurityHeadersMiddleware)
    async with await _client(app) as ac:
        r = await ac.post("/api/v1/echo", content=b"x" * 101)
    assert r.status_code == 413
    assert r.headers["x-content-type-options"] == "nosniff"


def test_body_limit_is_wired_into_the_app():
    from app.config import get_settings
    from app.main import create_app

    get_settings.cache_clear()
    app = create_app()
    limits = [m for m in app.user_middleware if m.cls is BodyLimitMiddleware]

    assert len(limits) == 1
    assert limits[0].kwargs["max_bytes"] == get_settings().max_request_bytes == 64 * 1024 * 1024
    # Inside CORS, so a browser can read the 413 instead of a CORS error.
    names = [m.cls.__name__ for m in app.user_middleware]
    assert names.index("CORSMiddleware") < names.index("BodyLimitMiddleware")
    # Inside SecurityHeaders, so the 413 carries the security headers too.
    assert names.index("SecurityHeadersMiddleware") < names.index("BodyLimitMiddleware")


def test_proxies_allow_just_above_the_app_cap():
    nginx = (REPO / "frontend" / "nginx.conf").read_text(encoding="utf-8")
    api_block = nginx[nginx.index("location /api/") :]
    api_block = api_block[: api_block.index("}")]
    assert re.search(r"client_max_body_size\s+65m;", api_block), api_block

    ingress = (REPO / "infra" / "kubernetes" / "base" / "ingress.yaml").read_text(encoding="utf-8")
    assert re.search(r'proxy-body-size:\s*"65m"', ingress)
