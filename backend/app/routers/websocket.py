"""WebSocket endpoint for real-time tenant event stream.

Auth: browsers can't set Authorization headers on WS handshakes, so we
accept the bearer token (Firebase ID token or dev token) as a `token` query
parameter. The same verification logic as the HTTP middleware is reused.
"""

from __future__ import annotations

import asyncio
import uuid

import structlog
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from starlette.concurrency import run_in_threadpool

from app.core.firebase_auth import TokenVerificationError, get_verifier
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
            websocket.app.state.db, user_id=user_id, tenant_id=tenant_id
        )
    except Exception as exc:
        log.warning("ws.member_access.lookup_failed", error_type=type(exc).__name__)
        return status.WS_1011_INTERNAL_ERROR, "service temporarily unavailable"
    if access is None or not access.is_active:
        return status.WS_1008_POLICY_VIOLATION, "access removed"
    if access.tenant_status in ("suspended", "cancelled"):
        return status.WS_1008_POLICY_VIOLATION, "workspace suspended"
    return None


@router.websocket("/ws")
async def realtime_stream(websocket: WebSocket, token: str = Query(...)) -> None:
    try:
        identity = await run_in_threadpool(get_verifier().verify, token)
    except TokenVerificationError:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="invalid token")
        return

    try:
        tenant_id = uuid.UUID(identity["tid"])
        user_id = uuid.UUID(identity["puid"])
    except (KeyError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="invalid token")
        return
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
                data={"user_id": str(user_id), "industry": identity.get("ind")},
            ).to_wire()
        )
        while True:
            # We don't currently accept inbound messages, but we need to await
            # something so the connection stays open and we observe disconnects.
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=_RECHECK_S)
            except TimeoutError:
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
        log.warning("ws.error", tenant=str(tenant_id), error=str(exc))
    finally:
        await manager.disconnect(websocket, tenant_id)
