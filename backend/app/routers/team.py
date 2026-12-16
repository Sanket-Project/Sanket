"""Workspace team: who has access, and owner/admin changes to it.

Before this router a workspace could invite people but never remove them or
change their role (audit 2026-12-15, P1-3). Ungated on purpose: offboarding a
member must work whether or not the workspace has paid.

Rules: owners and admins manage the team; only an owner may change an owner or
make someone an owner; nobody changes themself; an active owner always
remains; reactivation counts against the seat limit. Every change is audited,
ends the member's Firebase sessions and applies on their next request.
"""

from __future__ import annotations

import uuid

import structlog
from fastapi import APIRouter, Request
from sqlalchemy import func, select
from starlette.concurrency import run_in_threadpool

from app.config import get_settings
from app.core.exceptions import ConflictError, NotFoundError, PermissionDeniedError
from app.core.firebase_auth import get_verifier
from app.core.member_access import forget_member_access
from app.core.rbac import require_admin_db
from app.models.enums import UserRole
from app.models.tenant import Tenant, User
from app.routers.industry_router import TenantId, UserId
from app.routers.invites import _seats_used_locked
from app.schemas.team import TeamList, TeamMember, TeamMemberUpdate
from app.services import audit

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/team", tags=["team"])


@router.get("/members", response_model=TeamList)
async def list_members(
    request: Request, tenant_id: TenantId, _rbac: None = require_admin_db
) -> TeamList:
    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        rows = (
            await session.scalars(
                select(User)
                .where(User.tenant_id == tenant_id, User.role != UserRole.api_service)
                .order_by(User.created_at)
            )
        ).all()
        return TeamList(members=[TeamMember.model_validate(r) for r in rows])


@router.patch("/members/{member_id}", response_model=TeamMember)
async def update_member(
    member_id: uuid.UUID,
    body: TeamMemberUpdate,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: None = require_admin_db,
) -> TeamMember:
    if member_id == user_id:
        raise ConflictError("You can't change your own role or access. Ask another owner or admin.")

    db = request.app.state.db
    async with db.session(str(tenant_id)) as session:
        # Lock the workspace's owner rows first, so two owners demoting each
        # other at the same moment run one after the other and the second sees
        # the first's change. Without it both could succeed and leave none.
        await session.execute(
            select(User.id)
            .where(User.tenant_id == tenant_id, User.role == UserRole.owner)
            .with_for_update()
        )
        actor = await session.get(User, user_id, populate_existing=True)
        target = await session.get(User, member_id, populate_existing=True)
        if target is None or target.tenant_id != tenant_id or target.role == UserRole.api_service:
            raise NotFoundError("Member not found")
        if (
            actor is None
            or not actor.is_active
            or actor.role not in (UserRole.owner, UserRole.admin)
        ):
            raise PermissionDeniedError("Only an owner or admin can change the team.")

        new_role = UserRole(body.role) if body.role is not None else target.role
        new_active = body.is_active if body.is_active is not None else target.is_active
        if new_role == target.role and new_active == target.is_active:
            return TeamMember.model_validate(target)

        if UserRole.owner in (target.role, new_role) and actor.role != UserRole.owner:
            raise PermissionDeniedError(
                "Only an owner can change an owner or make someone an owner."
            )

        stops_being_owner = (
            target.role == UserRole.owner
            and target.is_active
            and (new_role != UserRole.owner or not new_active)
        )
        if stops_being_owner:
            active_owners = await session.scalar(
                select(func.count())
                .select_from(User)
                .where(
                    User.tenant_id == tenant_id,
                    User.role == UserRole.owner,
                    User.is_active.is_(True),
                )
            )
            if (active_owners or 0) <= 1:
                raise ConflictError("A workspace needs at least one active owner.")

        if new_active and not target.is_active:
            tenant = await session.get(Tenant, tenant_id)
            if (
                tenant is not None
                and await _seats_used_locked(session, tenant_id) >= tenant.max_users
            ):
                raise ConflictError(
                    f"Workspace seat limit reached ({tenant.max_users}). "
                    "Deactivate someone or revoke a pending invite first."
                )

        old = {"role": target.role.value, "is_active": target.is_active}
        target.role = new_role
        target.is_active = new_active
        await session.flush()

        if old["is_active"] != new_active:
            action = "user.reactivate" if new_active else "user.deactivate"
        else:
            action = "user.role_change"
        await audit.record(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            action=action,
            entity_type="user",
            entity_id=str(target.id),
            old_value=old,
            new_value={"role": new_role.value, "is_active": new_active},
            request_id=getattr(request.state, "request_id", None),
        )
        out = TeamMember.model_validate(target)
        firebase_uid = target.firebase_uid

    forget_member_access(member_id)
    if firebase_uid and get_settings().firebase_enabled:
        try:
            await run_in_threadpool(get_verifier().revoke_refresh_tokens, firebase_uid)
        except Exception as exc:
            # The per-request member check already enforces the change; a
            # failed revocation only delays when the old refresh token stops.
            log.warning("team.revoke_failed", member_id=str(member_id), error=type(exc).__name__)

    log.info("team.member_changed", member_id=str(member_id), action=action)
    return out
