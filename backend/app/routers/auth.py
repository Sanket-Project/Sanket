"""Authentication endpoints (Firebase-backed).

Flow
----
* **Production / staging (Firebase configured):** the SPA signs in with the
  Firebase JS SDK and obtains an ID token. It then calls ``POST /auth/session``
  with that token to confirm the user is provisioned/active and to fetch its
  tenant context. Every subsequent request carries the Firebase ID token as a
  bearer; ``TenantContextMiddleware`` verifies it.

* **Local dev (Firebase not configured):** ``POST /auth/dev-login`` checks the
  seeded email/password (Argon2) and returns a short-lived HS256 *dev token*
  with the same claim shape as a Firebase ID token. The SPA uses it identically.

The dev path is fenced off in production by ``Settings.require_firebase_in_
production`` and by an explicit ``firebase_enabled`` guard below.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update

from app.config import Settings, get_settings
from app.core.exceptions import (
    InvalidCredentialsError,
    TenantSuspendedError,
    TokenInvalidError,
)
from app.core.firebase_auth import TokenVerificationError, get_verifier
from app.core.login_attempt import (
    IP_MAX_ATTEMPTS,
    MAX_ATTEMPTS,
    _ip_key,
    is_locked_out,
    record_failure,
    record_success,
)
from app.core.security import verify_password
from app.middleware.rate_limit import client_ip_from_request
from app.models.enums import TenantStatus
from app.models.tenant import Tenant, User
from app.schemas.auth import (
    DevLoginRequest,
    DevLoginResponse,
    FirebaseConfig,
    SessionInfo,
)
from app.services import audit

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

SettingsDep = Annotated[Settings, Depends(get_settings)]


def _bearer(request: Request) -> str:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer ") or len(auth) <= 7:
        raise TokenInvalidError()
    return auth[7:]


def _client_ip(request: Request) -> str | None:
    return client_ip_from_request(request, get_settings().trusted_proxy_count)


@router.get("/config", response_model=FirebaseConfig)
async def auth_config(settings: SettingsDep) -> FirebaseConfig:
    """Public, non-secret Firebase web config so the SPA knows which auth mode
    to use. Exposes only values that are safe in a browser bundle."""
    return FirebaseConfig(
        enabled=settings.firebase_enabled,
        project_id=settings.firebase_project_id,
        api_key=settings.firebase_web_api_key,
    )


@router.post("/session", response_model=SessionInfo)
async def session(request: Request, settings: SettingsDep) -> SessionInfo:
    """Exchange a verified bearer token for the user's tenant context.

    Verifies the token (Firebase ID token or dev token), confirms the user is
    provisioned + active and the tenant is not suspended, lazily backfills the
    Firebase UID / custom claims on first sign-in, and returns session metadata.
    """
    token = _bearer(request)
    try:
        identity = get_verifier().verify_identity(token)
    except TokenVerificationError as exc:
        log.info("auth.session.verify_failed", error=str(exc))
        raise TokenInvalidError() from exc

    uid = str(identity.get("uid") or identity.get("sub") or "")
    email = identity.get("email")
    puid = identity.get("puid")
    if not uid:
        raise TokenInvalidError()

    db = request.app.state.db
    async with db.session_no_rls() as db_session:
        # Resolve the user: Firebase UID first, then PRISMA id (dev token), then
        # email (first-login backfill before the UID is linked).
        user_row: User | None = None
        if uid:
            user_row = await db_session.scalar(select(User).where(User.firebase_uid == uid))
        if user_row is None and puid:
            try:
                user_row = await db_session.get(User, uuid.UUID(str(puid)))
            except (ValueError, TypeError):
                user_row = None
        if user_row is None and email:
            user_row = await db_session.scalar(select(User).where(User.email == email))

        if user_row is None or not user_row.is_active:
            raise InvalidCredentialsError()

        tenant_row = await db_session.get(Tenant, user_row.tenant_id)
        if tenant_row is None:
            raise InvalidCredentialsError()
        if tenant_row.status == TenantStatus.suspended:
            raise TenantSuspendedError()

        # First-login linking + claim sync (Firebase mode only).
        if settings.firebase_enabled:
            if user_row.firebase_uid != uid:
                await db_session.execute(
                    update(User).where(User.id == user_row.id).values(firebase_uid=uid)
                )
            industries = [
                i.value if hasattr(i, "value") else str(i) for i in tenant_row.industries
            ]
            claims_stale = (
                str(identity.get("puid")) != str(user_row.id)
                or str(identity.get("tid")) != str(user_row.tenant_id)
                or str(identity.get("role")) != user_row.role.value
                or str(identity.get("ind")) != user_row.active_industry.value
            )
            if claims_stale:
                get_verifier().set_user_claims(
                    uid,
                    puid=str(user_row.id),
                    tid=str(user_row.tenant_id),
                    role=user_row.role.value,
                    ind=user_row.active_industry.value,
                    industries=industries,
                )

        await db_session.execute(
            update(User).where(User.id == user_row.id).values(last_login_at=datetime.now(tz=UTC))
        )
        await audit.record(
            db_session,
            tenant_id=tenant_row.id,
            user_id=user_row.id,
            action="user.login",
            entity_type="user",
            entity_id=str(user_row.id),
            industry=user_row.active_industry,
            ip_address=_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
            request_id=getattr(request.state, "request_id", None),
        )

        result = SessionInfo(
            user_id=user_row.id,
            tenant_id=tenant_row.id,
            role=user_row.role.value,
            active_industry=user_row.active_industry.value,
            email=user_row.email,
            full_name=user_row.full_name,
        )

    log.info("auth.session.ok", user_id=str(result.user_id), tenant_id=str(result.tenant_id))
    return result


@router.post("/dev-login", response_model=DevLoginResponse)
async def dev_login(
    body: DevLoginRequest, request: Request, settings: SettingsDep
) -> DevLoginResponse:
    """Local dev-only login. Returns a short-lived dev identity token.

    Disabled whenever Firebase is configured (and therefore always disabled in
    production, which requires Firebase)."""
    if settings.firebase_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    redis_client = getattr(request.app.state, "redis", None)
    attempt_key = _ip_key(body.tenant_slug, body.email)
    # Brute-force gate keyed on (tenant, email) AND client IP. The IP gate uses a
    # higher threshold to tolerate shared NAT while still catching attackers who
    # rotate the email to dodge the per-account counter.
    ip = _client_ip(request) or "unknown"
    ip_key = f"login_attempt:ip:{ip}"
    for key, limit in ((attempt_key, MAX_ATTEMPTS), (ip_key, IP_MAX_ATTEMPTS)):
        locked, retry_after = await is_locked_out(key, redis_client, max_attempts=limit)
        if locked:
            raise HTTPException(
                status_code=429,
                detail="Too many failed login attempts. Try again later.",
                headers={"Retry-After": str(retry_after)},
            )

    db = request.app.state.db
    async with db.session_no_rls() as db_session:
        tenant_row = await db_session.scalar(select(Tenant).where(Tenant.slug == body.tenant_slug))
        if tenant_row is None:
            await record_failure(attempt_key, redis_client)
            await record_failure(ip_key, redis_client)
            raise InvalidCredentialsError()
        if tenant_row.status == TenantStatus.suspended:
            raise TenantSuspendedError()

        user_row = await db_session.scalar(
            select(User).where(
                User.tenant_id == tenant_row.id,
                User.email == body.email,
                User.is_active.is_(True),
            )
        )
        if (
            user_row is None
            or not user_row.password_hash
            or not verify_password(body.password, user_row.password_hash, settings)
        ):
            await record_failure(attempt_key, redis_client)
            await record_failure(ip_key, redis_client)
            raise InvalidCredentialsError()

        await record_success(attempt_key, redis_client)
        await record_success(ip_key, redis_client)
        await db_session.execute(
            update(User).where(User.id == user_row.id).values(last_login_at=datetime.now(tz=UTC))
        )
        await audit.record(
            db_session,
            tenant_id=tenant_row.id,
            user_id=user_row.id,
            action="user.login",
            entity_type="user",
            entity_id=str(user_row.id),
            industry=user_row.active_industry,
            ip_address=_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
            request_id=getattr(request.state, "request_id", None),
        )

        industries = [
            i.value if hasattr(i, "value") else str(i) for i in tenant_row.industries
        ]
        token, expires_in = get_verifier().mint_dev_token(
            uid=str(user_row.id),
            puid=str(user_row.id),
            email=user_row.email,
            tid=str(tenant_row.id),
            role=user_row.role.value,
            ind=user_row.active_industry.value,
            industries=industries,
        )
        response = DevLoginResponse(
            access_token=token,
            expires_in=expires_in,
            user_id=user_row.id,
            tenant_id=tenant_row.id,
            role=user_row.role.value,
            active_industry=user_row.active_industry.value,
            email=user_row.email,
            full_name=user_row.full_name,
        )

    log.info("auth.dev_login.ok", user_id=str(response.user_id))
    return response


@router.post("/logout", status_code=204)
async def logout(request: Request, settings: SettingsDep) -> None:
    """Revoke the caller's Firebase refresh tokens (real mode) and audit.

    Relies on ``TenantContextMiddleware`` having already verified the bearer and
    populated ``request.state``."""
    user_id = getattr(request.state, "user_id", None)
    tenant_id = getattr(request.state, "tenant_id", None)
    firebase_uid = getattr(request.state, "firebase_uid", None)
    if user_id is None or tenant_id is None:
        return

    if settings.firebase_enabled and firebase_uid:
        try:
            get_verifier().revoke_refresh_tokens(firebase_uid)
        except Exception as exc:  # never fail logout on a revoke hiccup
            log.warning("auth.logout.revoke_failed", error=str(exc))

    db = request.app.state.db
    async with db.session(str(tenant_id)) as db_session:
        await audit.record(
            db_session,
            tenant_id=tenant_id,
            user_id=user_id,
            action="user.logout",
            entity_type="user",
            entity_id=str(user_id),
            request_id=getattr(request.state, "request_id", None),
        )
