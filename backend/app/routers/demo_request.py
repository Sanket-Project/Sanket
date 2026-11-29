"""Lead capture for people who have no workspace yet.

Two forms post here: the landing page's demo form (``source=landing_demo``, the
default, so that page needs no change) and sign-in's request-access form
(``source=request_access``). Public by design, so it is limited per network,
and it answers with an acknowledgement only.
"""

from __future__ import annotations

import structlog
from fastapi import APIRouter, HTTPException, Request

from app.config import get_settings
from app.core.login_attempt import is_locked_out, record_failure
from app.middleware.rate_limit import client_ip_from_request
from app.schemas.demo_request import DemoRequestCreate, DemoRequestReceived
from app.services.leads import insert_demo_request

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/demo-requests", tags=["demo-requests"])

# Accepted requests per network per login_attempt.WINDOW_SECONDS (15 minutes).
LEADS_PER_WINDOW = 5


@router.post("", response_model=DemoRequestReceived, status_code=201)
async def create_demo_request(body: DemoRequestCreate, request: Request) -> DemoRequestReceived:
    redis_client = getattr(request.app.state, "redis", None)
    ip = client_ip_from_request(request, get_settings().trusted_proxy_count) or "unknown"
    key = f"demo_request:ip:{ip}"
    locked, retry_after = await is_locked_out(key, redis_client, max_attempts=LEADS_PER_WINDOW)
    if locked:
        raise HTTPException(
            status_code=429,
            detail="Too many requests from this network. Try again in a few minutes.",
            headers={"Retry-After": str(retry_after)},
        )

    async with request.app.state.db.session() as session:
        lead_id = await insert_demo_request(session, body)
    # login_attempt's failure counter doubles as a plain per-network tally.
    await record_failure(key, redis_client)

    # The id and the form are enough to find the row; the address stays out of logs.
    log.info("demo_request.created", lead_id=str(lead_id), source=body.source)
    return DemoRequestReceived()
