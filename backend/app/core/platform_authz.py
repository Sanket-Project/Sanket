"""Platform operator authorization for every /api/v1/admin route (spec §4.5, §4.6).

One router-level dependency resolves the caller in the database on every
request. Customers of any role, and operators without an active role, get the
same 404 as an unknown route, so the console is never advertised.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Annotated, Final

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text

from app.config import get_settings
from app.services.admin import audit as platform_audit
from app.services.admin.audit import PlatformActor
from app.services.admin.tenant_scope import bind_tenant

PERMISSIONS: Final[dict[str, frozenset[str]]] = {
    "platform:read": frozenset({"support", "admin", "super_admin"}),
    "support:open": frozenset({"support", "admin", "super_admin"}),
    "tenants:write": frozenset({"admin", "super_admin"}),
    "users:write": frozenset({"admin", "super_admin"}),
    "billing:write": frozenset({"admin", "super_admin"}),
    "data:write": frozenset({"admin", "super_admin"}),
    "jobs:write": frozenset({"admin", "super_admin"}),
    "tenants:archive": frozenset({"super_admin"}),
    "billing:contract": frozenset({"super_admin"}),
}
_ISSUED: Final = object()
_PRINCIPAL = text("SELECT * FROM public.sanket_platform_principal(:user_id, :tenant_id)")


class PlatformAccessError(HTTPException):
    """A 403 with a machine-readable code, rendered as {"detail", "code"}."""

    def __init__(self, detail: str, code: str) -> None:
        super().__init__(status_code=403, detail=detail)
        self.code = code


@dataclass(frozen=True)
class PlatformPrincipal:
    user_id: uuid.UUID
    tenant_id: uuid.UUID
    email: str
    full_name: str
    role: str
    mfa_required: bool
    mfa_satisfied: bool
    issued_by: object = field(default=None, repr=False, compare=False)

    def __post_init__(self) -> None:
        if self.issued_by is not _ISSUED:
            raise TypeError("PlatformPrincipal is issued only by require_platform_admin")

    @property
    def permissions(self) -> list[str]:
        return sorted(name for name, roles in PERMISSIONS.items() if self.role in roles)

    def can(self, permission: str) -> bool:
        return self.role in PERMISSIONS[permission]

    @property
    def actor(self) -> PlatformActor:
        return PlatformActor(self.user_id, self.email, self.role)


async def require_platform_admin(request: Request) -> PlatformPrincipal:
    cached = getattr(request.state, "platform_principal", None)
    if isinstance(cached, PlatformPrincipal):
        return cached
    user_id = getattr(request.state, "user_id", None)
    tenant_id = getattr(request.state, "tenant_id", None)
    if user_id is None or tenant_id is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    db = request.app.state.db
    async with db.session() as session:
        row = (
            (await session.execute(_PRINCIPAL, {"user_id": user_id, "tenant_id": tenant_id}))
            .mappings()
            .first()
        )
    if row is None:
        await platform_audit.record_best_effort(
            db,
            actor_user_id=user_id,
            action="platform.access.denied",
            target_type="console",
            target_id=request.url.path,
            outcome="denied",
            detail={"reason": "not_platform_admin", "method": request.method},
            request=request,
        )
        raise HTTPException(status_code=404, detail="Not Found")
    mfa_required = get_settings().platform_mfa_required
    principal = PlatformPrincipal(
        user_id=row["user_id"],
        tenant_id=row["tenant_id"],
        email=row["email"],
        full_name=row["full_name"],
        role=row["platform_role"],
        mfa_required=mfa_required,
        mfa_satisfied=(not mfa_required)
        or bool(getattr(request.state, "auth_second_factor", None)),
        issued_by=_ISSUED,
    )
    request.state.platform_principal = principal
    if (
        principal.mfa_required
        and not principal.mfa_satisfied
        and not request.url.path.endswith("/admin/me")
    ):
        await platform_audit.record_best_effort(
            request.app.state.db,
            actor_user_id=principal.user_id,
            action="platform.access.denied",
            target_type="mfa",
            target_id=request.url.path,
            outcome="denied",
            detail={"reason": "mfa_required", "method": request.method},
            request=request,
        )
        raise PlatformAccessError("Multi-factor authentication is required", "mfa_required")
    return principal


CurrentPrincipal = Annotated[PlatformPrincipal, Depends(require_platform_admin)]


def require_permission(permission: str):
    if permission not in PERMISSIONS:
        raise ValueError(f"Unknown platform permission: {permission}")

    async def _check(request: Request, principal: CurrentPrincipal) -> PlatformPrincipal:
        if not principal.can(permission):
            await platform_audit.record_best_effort(
                request.app.state.db,
                actor_user_id=principal.user_id,
                action="platform.access.denied",
                target_type="permission",
                target_id=permission,
                outcome="denied",
                detail={"path": request.url.path, "method": request.method},
                request=request,
            )
            raise PlatformAccessError("Your platform role does not allow this", "permission_denied")
        return principal

    return _check


_ACTIVE_SUPPORT_SESSION = text(
    "SELECT session_id, expires_at FROM sanket_platform_support_session_active(:actor, :tenant)"
)


@dataclass(frozen=True)
class SupportGrant:
    """The caller's own live support session for the URL's workspace."""

    session_id: uuid.UUID
    expires_at: datetime


async def require_support_session(
    request: Request, tenant_id: uuid.UUID, principal: CurrentPrincipal
) -> SupportGrant:
    """Gate a route on the caller's own unexpired, unended session for ``tenant_id``."""
    async with request.app.state.db.session() as session:
        row = (
            (
                await session.execute(
                    _ACTIVE_SUPPORT_SESSION, {"actor": principal.user_id, "tenant": tenant_id}
                )
            )
            .mappings()
            .first()
        )
        customer = await bind_tenant(session, tenant_id)
        await platform_audit.record_platform_event(
            session,
            actor_user_id=principal.user_id,
            action="platform.support.read",
            target_type="support_session",
            target_id=str(row["session_id"]) if row else None,
            tenant_id=tenant_id,
            outcome="success" if row and customer else "denied",
            detail={"route": getattr(request.scope.get("route"), "path", "unknown")},
            request=request,
        )
    if customer is None:
        raise HTTPException(status_code=404, detail="Not Found")
    if row is None:
        raise PlatformAccessError("A support session is required", "support_session_required")
    return SupportGrant(session_id=row["session_id"], expires_at=row["expires_at"])
