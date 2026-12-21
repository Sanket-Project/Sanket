"""WebSocket endpoint for real-time tenant event stream.

Use authenticated HTTP to mint a 30-second single-use Redis ticket.
"""

from __future__ import annotations

import asyncio
import hashlib
import secrets
import uuid

import structlog
from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from starlette.responses import JSONResponse

from app.core.member_access import ACCESS_TTL_S, load_member_access
from app.realtime import get_connection_manager
from app.realtime.events import RealtimeEvent

log = structlog.get_logger(__name__)
router = APIRouter()

# An open socket re-runs the member check this often, so a removed member or a
# suspended workspace stops receiving events within about a minute (the HTTP
# path re-checks per request, through the same cache).
_RECHECK_S = ACCESS_TTL_S / 2


async def _access_refusal(
    websocket: WebSocket, user_id: uuid.UUID, tenant_id: uuid.UUID
) -> tuple[int, str] | None:
    """Return (close code, reason) if this member may not hold a socket now."""
    try:
        access = await load_member_access(
            websocket.app.state.db, user_id=user_id, tenant_id=tenant_id, fresh=True
        )
    except Exception as exc:
        log.warning("ws.member_access.lookup_failed", error_type=type(exc).__name__)
        return status.WS_1011_INTERNAL_ERROR, "service temporarily unavailable"
    if access is None or not access.is_active:
        return status.WS_1008_POLICY_VIOLATION, "access removed"
    if access.tenant_status in ("suspended", "cancelled"):
        return status.WS_1008_POLICY_VIOLATION, "workspace suspended"
    return None


def _ticket_key(ticket: str) -> str:
    return "sanket:ws:" + hashlib.sha256(ticket.encode()).hexdigest()


@router.post("/api/v1/auth/ws-ticket")
async def issue_ticket(request: Request) -> JSONResponse:
    tenant, user = request.state.tenant_id, request.state.user_id
    if not tenant or not user:
        raise HTTPException(status_code=401, detail="Sign in first")
    ticket = secrets.token_urlsafe(32)
    try:
        issued = await request.app.state.redis.set(
            _ticket_key(ticket),
            f"{tenant}:{user}:{getattr(request.state, 'industry_code', '') or ''}",
            ex=30,
            nx=True,
        )
    except Exception:
        issued = False
    if not issued:
        raise HTTPException(status_code=503, detail="Live updates unavailable")
    return JSONResponse({"ticket": ticket}, headers={"Cache-Control": "no-store"})


async def consume_ticket(redis, ticket: str) -> tuple[uuid.UUID, uuid.UUID, str] | None:
    if len(ticket) != 43:
        return None
    identity = await redis.getdel(_ticket_key(ticket))
    if not identity:
        return None
    parts = identity.split(":", 2)
    if len(parts) != 3:
        return None
    tenant, user, industry = parts
    return uuid.UUID(tenant), uuid.UUID(user), industry


@router.websocket("/ws")
async def realtime_stream(websocket: WebSocket, ticket: str = "") -> None:
    try:
        identity = await consume_ticket(websocket.app.state.redis, ticket)
    except Exception:
        await websocket.close(
            code=status.WS_1011_INTERNAL_ERROR, reason="service temporarily unavailable"
        )
        return
    if identity is None:
        await websocket.close(
            code=status.WS_1008_POLICY_VIOLATION, reason="expired or invalid ticket"
        )
        return
    tenant_id, user_id, industry = identity
    refusal = await _access_refusal(websocket, user_id, tenant_id)
    if refusal is not None:
        await websocket.close(code=refusal[0], reason=refusal[1])
        return
    manager = get_connection_manager()
    await manager.connect(websocket, tenant_id)

    try:
        # Hello frame so the client knows the connection is live. Inside the
        # try: a browser can drop the socket before it is sent.
        await websocket.send_json(
            RealtimeEvent(
                type="connection.ready",
                tenant_id=tenant_id,
                data={"user_id": str(user_id), "industry": industry or None},
            ).to_wire()
        )
        loop = asyncio.get_running_loop()
        deadline = loop.time() + _RECHECK_S
        while True:
            # We don't currently accept inbound messages, but we need to await
            # something so the connection stays open and we observe disconnects.
            try:
                msg = await asyncio.wait_for(
                    websocket.receive_text(), timeout=max(0, deadline - loop.time())
                )
            except TimeoutError:
                deadline = loop.time() + _RECHECK_S
                refusal = await _access_refusal(websocket, user_id, tenant_id)
                if refusal is not None:
                    log.info("ws.access_revoked", tenant=str(tenant_id), reason=refusal[1])
                    await websocket.close(code=refusal[0], reason=refusal[1])
                    break
                continue
            if msg == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        log.info("ws.client_disconnected", tenant=str(tenant_id))
    except Exception as exc:
        log.warning("ws.error", tenant=str(tenant_id), error=type(exc).__name__)
    finally:
        await manager.disconnect(websocket, tenant_id)
