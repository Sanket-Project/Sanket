"""Account access and owner-managed closure."""

import uuid
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.core.rbac import require_owner_db
from app.routers.industry_router import TenantId, UserId
from app.services import audit
from app.services.privacy import delete_firebase_identity, erase

router = APIRouter(prefix="/auth/privacy", tags=["privacy"])


class Consent(BaseModel):
    purpose: Literal["optional_messages", "ai_processing"]
    granted: bool
    version: str = Field(pattern=r"^[A-Za-z0-9._-]{1,40}$")


class Confirmation(BaseModel):
    confirm: uuid.UUID


async def _customer(session, tenant):
    if not await session.scalar(
        text("SELECT id FROM tenants WHERE id=:t AND account_kind='customer' FOR UPDATE"),
        {"t": tenant},
    ):
        raise HTTPException(403, "Contact the account administrator")


@router.get("/consents")
async def list_consents(request: Request, response: Response, tenant: TenantId, user: UserId):
    async with request.app.state.db.session(str(tenant)) as s:
        rows = (
            await s.execute(
                text(
                    "SELECT id, purpose, granted, version, recorded_at FROM privacy_consents "
                    "WHERE tenant_id=:t AND user_id=:u ORDER BY recorded_at DESC"
                ),
                {"t": tenant, "u": user},
            )
        ).mappings()
        items = [dict(row) for row in rows]
    response.headers["Cache-Control"] = "no-store"
    return {"items": items}


@router.post("/consents")
async def consent(request: Request, tenant: TenantId, user: UserId, body: Consent):
    async with request.app.state.db.session(str(tenant)) as s:
        recorded = await s.scalar(
            text("""INSERT INTO privacy_consents(tenant_id,user_id,purpose,granted,version)
            VALUES(:t,:u,:purpose,:granted,:version) RETURNING recorded_at"""),
            {"t": tenant, "u": user, **body.model_dump()},
        )
    return {"recorded_at": recorded}


async def _export(request, response, tenant, user, *, workspace):
    args = {"t": tenant, "u": user, "all_users": workspace}
    async with request.app.state.db.session(str(tenant)) as s:
        result = {}
        for key, sql in {
            "workspace": "SELECT id,display_name,industry,data_retention_days FROM tenants WHERE id=:t",
            "members": "SELECT id,email,full_name,role,is_active,last_login_at FROM users WHERE tenant_id=:t AND (:all_users OR id=:u)",
            "consents": "SELECT user_id,purpose,granted,version,recorded_at FROM privacy_consents WHERE tenant_id=:t AND (:all_users OR user_id=:u)",
            "activity": "SELECT user_id,action,occurred_at FROM audit_log WHERE tenant_id=:t AND (:all_users OR user_id=:u)",
        }.items():
            result[key] = [dict(row) for row in (await s.execute(text(sql), args)).mappings()]
        await audit.record(
            s,
            tenant_id=tenant,
            user_id=user,
            action="privacy.export",
            entity_type="tenant" if workspace else "user",
            strict=True,
        )
    response.headers["Cache-Control"] = "no-store"
    return result


@router.get("/export")
async def personal_export(request: Request, response: Response, tenant: TenantId, user: UserId):
    return await _export(request, response, tenant, user, workspace=False)


@router.get("/workspace", dependencies=[require_owner_db])
async def workspace_export(request: Request, response: Response, tenant: TenantId, user: UserId):
    return await _export(request, response, tenant, user, workspace=True)


@router.post("/erase")
async def erase_me(request: Request, tenant: TenantId, user: UserId, body: Confirmation):
    if body.confirm != tenant:
        raise HTTPException(409, "Confirm the workspace ID")
    async with request.app.state.db.session(str(tenant)) as s:
        await _customer(s, tenant)
        firebase_uid = await erase(s, tenant, user)
    await delete_firebase_identity(firebase_uid)
    return {"status": "pseudonymized"}


@router.post("/offboard", dependencies=[require_owner_db])
async def offboard(request: Request, tenant: TenantId, user: UserId, body: Confirmation):
    if body.confirm != tenant:
        raise HTTPException(409, "Confirm the workspace ID")
    async with request.app.state.db.session(str(tenant)) as s:
        await _customer(s, tenant)
        due = await s.scalar(
            text("""INSERT INTO privacy_offboarding(tenant_id,requested_by,due_at)
            VALUES(:t,:u,now()+interval '30 days') ON CONFLICT DO NOTHING RETURNING due_at"""),
            {"t": tenant, "u": user},
        )
        if not due:
            raise HTTPException(409, "Already scheduled")
        await audit.record(
            s,
            tenant_id=tenant,
            user_id=user,
            action="privacy.scheduled",
            entity_type="tenant",
            strict=True,
        )
    return {"due_at": due}


@router.delete("/offboard", dependencies=[require_owner_db])
async def cancel(request: Request, tenant: TenantId, user: UserId):
    async with request.app.state.db.session(str(tenant)) as s:
        if not await s.scalar(
            text(
                "DELETE FROM privacy_offboarding WHERE tenant_id=:t AND due_at>now() RETURNING tenant_id"
            ),
            {"t": tenant},
        ):
            raise HTTPException(409, "No pending closure")
        await audit.record(
            s,
            tenant_id=tenant,
            user_id=user,
            action="privacy.cancelled",
            entity_type="tenant",
            strict=True,
        )
    return {"status": "cancelled"}
