from __future__ import annotations

import re
import uuid
from collections.abc import Awaitable, Callable

import structlog
from fastapi import Request, Response
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.config import get_settings
from app.core.firebase_auth import TokenVerificationError, get_verifier
from app.core.member_access import load_member_access
from app.core.rbac import viewer_may_write
from app.models.enums import IndustryCode

log = structlog.get_logger(__name__)

_PUBLIC_PATHS: frozenset[str] = frozenset(
    [
        "/",
        "/livez",
        "/health",
        "/api/v1/health",
        "/health/detailed",
        "/metrics",
        "/docs",
        "/redoc",
        "/openapi.json",
        "/api/v1/auth/config",
        "/api/v1/auth/session",
        # The canonical industry list. The signup form must render it before
        # anyone holds a token, and it is public information besides.
        "/api/v1/industry/catalog",
        "/api/v1/auth/dev-login",
        # Self-service registration: a brand-new user has no bearer yet.
        "/api/v1/auth/signup",
        # Google OAuth first-time sign-in: the Firebase ID token is in the
        # request body (verified server-side); no bearer header exists yet.
        "/api/v1/auth/google-signup",
        # Invite redemption: the invitee has no account, and therefore no
        # bearer, until this call creates one. Authenticated by the one-time
        # token in the body, which the handler compares by hash.
        "/api/v1/auth/accept-invite",
        # Public demo: authenticates the shared sandbox account server-side, so
        # it must be reachable without an existing bearer.
        "/api/v1/auth/sandbox-session",
        # Shopify calls this server-to-server with its own HMAC signature (no
        # bearer); the handler verifies authenticity itself.
        "/api/v1/integrations/shopify/webhook",
        # Generic push ingest (rest_api / webhooks connectors): authenticated by
        # the per-connection push token (X-Sanket-Token / Bearer), not a JWT —
        # the handler resolves the tenant from the token hash itself.
        "/api/v1/integrations/ingest",
    ]
)


_SAFE_REQUEST_ID = re.compile(r"[A-Za-z0-9._-]{1,128}")


class TenantContextMiddleware(BaseHTTPMiddleware):
    """Extract JWT from every request, set tenant/user context on request.state.

    request.state attributes set:
        user_id       (uuid.UUID | None)
        tenant_id     (uuid.UUID | None)
        role          (str | None)
        industry_code (str | None)
        request_id    (str)
    """

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        raw_request_id = request.headers.get("X-Request-ID", "")
        request_id = (
            raw_request_id if _SAFE_REQUEST_ID.fullmatch(raw_request_id) else str(uuid.uuid4())
        )
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)

        request.state.request_id = request_id
        request.state.user_id = None
        request.state.tenant_id = None
        request.state.role = None
        request.state.industry_code = None
        request.state.firebase_uid = None
        request.state.auth_second_factor = None

        if self._is_public(request):
            response = await call_next(request)
            response.headers["X-Request-ID"] = request_id
            return response

        token = self._extract_bearer(request)
        if token is None:
            return self._unauthorized("Authentication required", request_id)

        try:
            # Firebase ID-token verification is a synchronous, potentially
            # network-bound call (signature check + optional revocation lookup).
            # Run it off the event loop so a single blocking verify cannot stall
            # the worker for every other in-flight request.
            if get_settings().firebase_enabled:
                identity = await run_in_threadpool(get_verifier().verify, token)
            else:
                # Dev-token path is pure-CPU JWT decode — no need to offload.
                identity = get_verifier().verify(token)
        except TokenVerificationError as exc:
            log.info("auth.token.rejected", error=type(exc).__name__)
            return self._unauthorized("Token is invalid or has expired", request_id)

        try:
            user_id = uuid.UUID(identity["puid"])
            tenant_id = uuid.UUID(identity["tid"])
        except (KeyError, ValueError):
            return self._unauthorized("Token is invalid", request_id)
        industry_code = identity["ind"]

        # The token proves who signed in; the database says whether they still
        # belong. A removed member, a closed workspace or a changed role takes
        # effect now rather than when the token expires (audit P1-3).
        try:
            access = await load_member_access(
                request.app.state.db, user_id=user_id, tenant_id=tenant_id
            )
        except Exception as exc:
            log.error("auth.member_access.lookup_failed", error=type(exc).__name__)
            return JSONResponse(
                status_code=503,
                content={"detail": "Service temporarily unavailable"},
                headers={"X-Request-ID": request_id},
            )
        if access is None or not access.is_active:
            log.info("auth.member_access.removed", user_id=str(user_id))
            return self._unauthorized(
                "Your access to this workspace has been removed.", request_id, code="access_removed"
            )
        if access.tenant_status in ("suspended", "cancelled"):
            detail = (
                "Tenant account is suspended. Contact support."
                if access.tenant_status == "suspended"
                else "This workspace has been closed."
            )
            return JSONResponse(
                status_code=402,
                content={"detail": detail},
                headers={"X-Request-ID": request_id},
            )
        role = access.role

        # A workspace is scoped to exactly one industry, so this header can no
        # longer select anything: it may only agree with the token.
        #
        # It used to authorize switching against the token's `industries` claim
        # — which signup filled with all five verticals, so "switch to a
        # subscribed industry" meant "switch to any industry". The header is
        # kept as an explicit deny rather than silently ignored so an old client
        # still sending another industry fails loudly instead of quietly reading
        # the wrong module.
        override = request.headers.get("X-Industry-Code")
        if override:
            try:
                requested = IndustryCode(override).value
            except ValueError:
                return JSONResponse(
                    status_code=400,
                    content={"detail": f"Unknown industry code: {override}"},
                    headers={"X-Request-ID": request_id},
                )
            if requested != industry_code:
                log.warning(
                    "auth.industry_switch.denied",
                    requested=requested,
                    tenant_industry=industry_code,
                )
                return JSONResponse(
                    status_code=403,
                    content={
                        "detail": f"This workspace is not configured for the {requested} industry"
                    },
                    headers={"X-Request-ID": request_id},
                )

        if role == "viewer" and not viewer_may_write(request.method, request.url.path):
            log.info("auth.viewer_write.denied", method=request.method, path=request.url.path)
            return JSONResponse(
                status_code=403,
                content={
                    "detail": "Viewers have read-only access to this workspace. "
                    "Ask an owner or admin to change your role."
                },
                headers={"X-Request-ID": request_id},
            )

        request.state.user_id = user_id
        request.state.tenant_id = tenant_id
        request.state.role = role
        request.state.industry_code = industry_code
        request.state.firebase_uid = identity.get("uid")
        request.state.auth_second_factor = identity.get("second_factor")

        structlog.contextvars.bind_contextvars(
            user_id=str(user_id),
            tenant_id=str(tenant_id),
            role=role,
            industry=industry_code,
        )

        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response

    @staticmethod
    def _unauthorized(detail: str, request_id: str, code: str | None = None) -> JSONResponse:
        content = {"detail": detail} if code is None else {"detail": detail, "code": code}
        return JSONResponse(
            status_code=401,
            content=content,
            headers={"WWW-Authenticate": "Bearer", "X-Request-ID": request_id},
        )

    @staticmethod
    def _is_public(request: Request) -> bool:
        path = request.url.path
        # Diagnostics can use an ops token, or a fully verified operator bearer.
        if path == "/health/detailed" and "authorization" in request.headers:
            return False
        if path in _PUBLIC_PATHS:
            return True
        if path.startswith("/static/"):
            return True
        return False

    @staticmethod
    def _extract_bearer(request: Request) -> str | None:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer ") and len(auth) > 7:
            return auth[7:]
        return None
