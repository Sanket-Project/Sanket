"""Refuse over-sized API request bodies before anything reads them.

Upload handlers check their own per-file limit, but only after the framework
has already spooled the whole multipart body; nothing bounded the request as
a whole (audit 2026-12-15, P2-1). This pure-ASGI layer rejects a declared
``Content-Length`` over the cap at once, and counts streamed (chunked) bodies
as they arrive, answering 413 as soon as the cap is passed.
"""

from __future__ import annotations

import json
import re
import uuid

from starlette.types import ASGIApp, Message, Receive, Scope, Send


class _BodyTooLargeError(Exception):
    pass


_SAFE_REQUEST_ID = re.compile(rb"[A-Za-z0-9._-]{1,128}")


def _request_id(scope: Scope) -> bytes:
    """Echo the caller's X-Request-ID when it is safe to put in a header, else make one."""
    for name, value in scope.get("headers", []):
        if name == b"x-request-id" and _SAFE_REQUEST_ID.fullmatch(value):
            return value
    return str(uuid.uuid4()).encode()


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, *, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            await self.app(scope, receive, send)
            return

        for name, value in scope.get("headers", []):
            if name == b"content-length":
                try:
                    declared = int(value)
                except ValueError:
                    break
                if declared > self.max_bytes:
                    await self._too_large(scope, send)
                    return
                break

        received = 0
        overflowed = False
        answered = False  # our 413 (or the app's own response) has been sent

        async def limited_receive() -> Message:
            nonlocal received, overflowed
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    overflowed = True
                    raise _BodyTooLargeError
            return message

        async def guarded_send(message: Message) -> None:
            nonlocal answered
            if overflowed:
                # FastAPI turns any error while parsing File()/Form()/JSON
                # bodies into its own 400 (or a 500): replace that with the
                # 413 that says what actually happened, exactly once.
                if not answered:
                    answered = True
                    await self._too_large(scope, send)
                return
            if message["type"] == "http.response.start":
                answered = True
            await send(message)

        try:
            await self.app(scope, limited_receive, guarded_send)
        except _BodyTooLargeError:
            pass
        if overflowed and not answered:
            await self._too_large(scope, send)

    async def _too_large(self, scope: Scope, send: Send) -> None:
        megabytes = self.max_bytes // (1024 * 1024)
        body = json.dumps(
            {
                "detail": f"Request too large. The limit is {megabytes} MB per request; "
                "send fewer or smaller files."
            }
        ).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 413,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                    (b"connection", b"close"),
                    (b"x-request-id", _request_id(scope)),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
