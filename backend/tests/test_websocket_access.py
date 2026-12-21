"""The realtime socket obeys the member check too (remediation 2026-12-15, final review).

/ws verified only the token, so a deactivated member or a suspended workspace
kept receiving tenant events on an open socket. The handshake now runs the
same member check as HTTP, and open sockets re-check periodically.
"""

from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace

import pytest
from fastapi import WebSocketDisconnect
from sqlalchemy import text

from app.core.member_access import forget_member_access
from app.routers import websocket as ws_router

POLICY = 1008
UNAVAILABLE = 1011


class _Socket:
    def __init__(self, db) -> None:
        self.app = SimpleNamespace(state=db)
        self.accepted = False
        self.closed: tuple[int, str | None] | None = None
        self.sent: list = []
        self._incoming: asyncio.Queue = asyncio.Queue()

    async def accept(self) -> None:
        self.accepted = True

    async def close(self, code: int = 1000, reason: str | None = None) -> None:
        self.closed = (code, reason)

    async def send_json(self, data) -> None:
        self.sent.append(data)

    async def send_text(self, data: str) -> None:
        self.sent.append(data)

    async def receive_text(self) -> str:
        message = await self._incoming.get()
        if message is None:
            raise WebSocketDisconnect(1000)
        return message


async def _run(socket: _Socket, token: str) -> None:
    """Run the handler; a socket that is never closed shows as a timeout, not a hang."""
    try:
        await asyncio.wait_for(ws_router.realtime_stream(socket, ticket=token), timeout=5)
    except TimeoutError:
        pytest.fail(f"socket left open: accepted={socket.accepted} closed={socket.closed}")


async def _member(
    client, db_session, signed_in_workspace
) -> tuple[uuid.UUID, uuid.UUID, str, object]:
    tenant_id, headers = await signed_in_workspace()
    user_id = await db_session.scalar(
        text("SELECT id FROM users WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )
    from unittest.mock import AsyncMock

    state = client._transport.app.state
    redis = AsyncMock()
    from unittest.mock import MagicMock
    redis.register_script = MagicMock(return_value=AsyncMock(return_value=0))
    original = state.redis
    state.redis = redis
    try:
        result = await client.post("/api/v1/auth/ws-ticket", headers=headers)
        assert result.status_code == 200
        ticket = result.json()["ticket"]
        redis.getdel.return_value = redis.set.await_args.args[1]
        return tenant_id, user_id, ticket, SimpleNamespace(db=state.db, redis=redis)
    finally:
        state.redis = original


@pytest.mark.asyncio
async def test_deactivated_member_cannot_open_a_socket(client, db_session, signed_in_workspace):
    tenant_id, _, token, db = await _member(client, db_session, signed_in_workspace)
    await db_session.execute(
        text("UPDATE users SET is_active = FALSE WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()
    socket = _Socket(db)

    await _run(socket, token)

    assert socket.accepted is False
    assert socket.closed[0] == POLICY


@pytest.mark.asyncio
async def test_suspended_workspace_cannot_open_a_socket(client, db_session, signed_in_workspace):
    tenant_id, _, token, db = await _member(client, db_session, signed_in_workspace)
    await db_session.execute(
        text("UPDATE tenants SET status = CAST('suspended' AS tenant_status) WHERE id = :t"),
        {"t": str(tenant_id)},
    )
    await db_session.commit()
    socket = _Socket(db)

    await _run(socket, token)

    assert socket.accepted is False
    assert socket.closed[0] == POLICY


@pytest.mark.asyncio
async def test_open_socket_is_closed_after_deactivation(
    client, db_session, signed_in_workspace, monkeypatch
):
    tenant_id, user_id, token, db = await _member(client, db_session, signed_in_workspace)
    monkeypatch.setattr(ws_router, "_RECHECK_S", 0.05)
    socket = _Socket(db)
    task = asyncio.create_task(ws_router.realtime_stream(socket, ticket=token))
    for _ in range(100):
        if socket.sent:
            break
        await asyncio.sleep(0.01)
    assert socket.accepted is True
    assert socket.sent[0]["type"] == "connection.ready"

    await db_session.execute(
        text("UPDATE users SET is_active = FALSE WHERE id = :u"), {"u": str(user_id)}
    )
    await db_session.commit()
    forget_member_access(user_id)
    await asyncio.wait_for(task, timeout=5)

    assert socket.closed is not None
    assert socket.closed[0] == POLICY


@pytest.mark.asyncio
async def test_failed_member_check_refuses_the_socket(
    client, db_session, signed_in_workspace, monkeypatch
):
    _, _, token, db = await _member(client, db_session, signed_in_workspace)

    async def _down(*args, **kwargs):
        raise ConnectionError("database unavailable")

    monkeypatch.setattr(ws_router, "load_member_access", _down, raising=False)
    socket = _Socket(db)

    await _run(socket, token)

    assert socket.accepted is False
    assert socket.closed[0] == UNAVAILABLE


class _DroppedSocket(_Socket):
    """The browser goes away before the first message, as one did during sign-in."""

    async def send_json(self, data) -> None:
        raise WebSocketDisconnect(1006)


@pytest.mark.asyncio
async def test_socket_dropped_before_first_message_is_unregistered(
    client, db_session, signed_in_workspace
):
    tenant_id, _, token, db = await _member(client, db_session, signed_in_workspace)
    socket = _DroppedSocket(db)

    await _run(socket, token)

    assert socket.accepted is True
    assert ws_router.get_connection_manager().connection_count(tenant_id) == 0


async def test_ticket_is_bound_and_consumed_once():
    import json
    from unittest.mock import AsyncMock

    redis = AsyncMock()
    tenant, user = uuid.uuid4(), uuid.uuid4()
    request = SimpleNamespace(
        state=SimpleNamespace(tenant_id=tenant, user_id=user),
        app=SimpleNamespace(state=SimpleNamespace(redis=redis)),
    )
    response = await ws_router.issue_ticket(request)
    ticket = json.loads(response.body)["ticket"]
    key, value = redis.set.await_args.args
    assert ticket not in key
    assert redis.set.await_args.kwargs["ex"] == 30
    redis.getdel.side_effect = [value, None]
    assert await ws_router.consume_ticket(redis, ticket) == (tenant, user, "")
    assert await ws_router.consume_ticket(redis, ticket) is None
    redis.getdel.assert_called_with(key)
