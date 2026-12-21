"""Who is signed in to the console, and the audited console sign-in."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text

from app.config import get_settings
from app.core.platform_authz import CurrentPrincipal, PlatformPrincipal, require_permission
from app.schemas.admin import AdminMe, AdminSignInRecorded
from app.services.admin import audit as platform_audit

router = APIRouter(tags=["platform-admin"])


@router.get("/me", response_model=AdminMe)
async def me(principal: CurrentPrincipal) -> AdminMe:
    settings = get_settings()
    return AdminMe(
        user_id=principal.user_id,
        email=principal.email,
        full_name=principal.full_name,
        role=principal.role,
        permissions=principal.permissions,
        mfa_required=principal.mfa_required,
        mfa_satisfied=principal.mfa_satisfied,
        environment=settings.app_env,
        git_sha=None if settings.git_sha in ("", "unknown") else settings.git_sha,
    )


@router.post("/session", response_model=AdminSignInRecorded)
async def record_sign_in(
    request: Request,
    principal: Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))],
) -> AdminSignInRecorded:
    async with request.app.state.db.session() as session:
        await platform_audit.record_platform_event(
            session,
            actor_user_id=principal.user_id,
            action="platform.console.sign_in",
            target_type="console",
            request=request,
        )
        recorded_at = await session.scalar(text("SELECT now()"))
    return AdminSignInRecorded(recorded_at=recorded_at)
