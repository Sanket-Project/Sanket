"""Read-only planning sheet and administrator-owned ranking settings."""

from datetime import UTC, date, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.config import get_settings
from app.core.exceptions import AuthenticationError
from app.core.rbac import require_admin, require_role
from app.models.tenant import Tenant
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.services.buying_sheet import DEFAULT_HORIZON, HORIZONS, BuyingSheet
from app.services.buying_sheet_loader import load_sheet
from app.services.buying_sheet_locks import (
    LockConflictError,
    LockTargetMissingError,
    create_locks,
    release_lock,
)
from app.services.buying_sheet_send import SendSettings, merge_send, send_settings
from app.services.decision_builder import load_policy
from app.services.notifications.email import EmailConfig

router = APIRouter(prefix="/buying-sheet", tags=["buying-sheet"])
can_lock = require_role(["owner", "admin", "analyst"])


def valid_horizon(horizon: int = Query(DEFAULT_HORIZON)) -> int:
    if horizon not in HORIZONS:
        raise HTTPException(422, f"Horizon must be one of {', '.join(map(str, HORIZONS))} days")
    return horizon


async def _load(session, tenant_id, industry, horizon) -> BuyingSheet:
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise AuthenticationError()
    return await load_sheet(
        session,
        tenant_id=tenant_id,
        industry=industry,
        policy=load_policy(tenant.settings),
        now=datetime.now(UTC),
        horizon=horizon,
    )


async def current_sheet(db, tenant_id, industry, horizon=DEFAULT_HORIZON) -> BuyingSheet:
    async with db.session(str(tenant_id)) as session:
        return await _load(session, tenant_id, industry, horizon)


@router.get("")
async def get_sheet(
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    horizon: int = Depends(valid_horizon),
) -> BuyingSheet:
    return await current_sheet(request.app.state.db, tenant_id, ctx.code, horizon)


class LockItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    product_id: UUID
    colour: str = Field(min_length=1, max_length=200)


class LockRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[LockItem] = Field(min_length=1, max_length=500)
    expected_on: date
    horizon: int


class ReleaseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Literal["unlocked", "received"]


@router.post("/locks", status_code=201)
async def lock_for_production(
    body: LockRequest,
    request: Request,
    ctx: ActiveIndustry,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: None = can_lock,
) -> list[dict]:
    valid_horizon(body.horizon)
    now = datetime.now(UTC)
    if body.expected_on < now.date():
        raise HTTPException(422, "The expected date cannot be in the past")
    try:
        async with request.app.state.db.session(str(tenant_id)) as session:
            sheet = await _load(session, tenant_id, ctx.code, body.horizon)
            rows = await create_locks(
                session,
                tenant_id=tenant_id,
                industry=ctx.code,
                sheet=sheet,
                items=body.items,
                expected_on=body.expected_on,
                user_id=user_id,
                now=now,
            )
            return [
                {
                    "id": str(row.id),
                    "product_id": str(row.product_id),
                    "colour": row.colour,
                    "quantities": row.quantities,
                    "expected_on": row.expected_on.isoformat(),
                }
                for row in rows
            ]
    except LockConflictError as error:
        raise HTTPException(409, str(error)) from None
    except LockTargetMissingError as error:
        raise HTTPException(404, f"Nothing to lock for {error}") from None


@router.post("/locks/{lock_id}/release")
async def release_production_lock(
    lock_id: UUID,
    body: ReleaseRequest,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: None = can_lock,
) -> dict:
    try:
        async with request.app.state.db.session(str(tenant_id)) as session:
            await release_lock(
                session,
                tenant_id=tenant_id,
                lock_id=lock_id,
                reason=body.reason,
                user_id=user_id,
                now=datetime.now(UTC),
            )
    except LockConflictError as error:
        raise HTTPException(409, str(error)) from None
    except LockTargetMissingError:
        raise HTTPException(404, "Lock not found") from None
    return {"id": str(lock_id), "reason": body.reason}


class SheetSettings(BaseModel):
    winning_count: int = Field(strict=True, gt=0)
    moderate_count: int = Field(strict=True, gt=0)


@router.put("/settings")
async def update_settings(
    body: SheetSettings, request: Request, tenant_id: TenantId, _rbac: None = require_admin
) -> dict:
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.scalar(
            select(Tenant).where(Tenant.id == tenant_id).with_for_update()
        )
        if tenant is None:
            raise AuthenticationError()
        settings = dict(tenant.settings or {})
        settings["buying_sheet"] = {**(settings.get("buying_sheet") or {}), **body.model_dump()}
        tenant.settings = settings
        await session.flush()
    return body.model_dump()


def _send_response(settings):
    app_settings = get_settings()
    configured = EmailConfig.from_settings(app_settings).configured
    return {
        "config": send_settings(settings),
        "delivery": {
            "configured": configured,
            "detail": "Email delivery is configured."
            if configured
            else "Email is not configured. Ask your operator to configure SMTP.",
        },
        "worker_enabled": app_settings.buying_sheet_send_worker_enabled,
    }


@router.get("/send")
async def get_send_settings(request: Request, tenant_id: TenantId, _rbac: None = require_admin):
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        return _send_response(tenant.settings)


@router.put("/send")
async def update_send_settings(
    body: SendSettings,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    _rbac: None = require_admin,
):
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.scalar(
            select(Tenant).where(Tenant.id == tenant_id).with_for_update()
        )
        if tenant is None:
            raise AuthenticationError()
        merge_send(tenant, {**body.model_dump(), "configured_by": str(user_id)})
        await session.flush()
        return _send_response(tenant.settings)


class TestSend(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: bool = Field(strict=True)


@router.post("/send/test")
async def send_test_email(
    body: TestSend,
    request: Request,
    tenant_id: TenantId,
    user_id: UserId,
    ctx: ActiveIndustry,
    _rbac: None = require_admin,
):
    if body.confirm is not True:
        raise HTTPException(400, "Confirm the test email before sending")
    from app.workers.buying_sheet_send import SendForbiddenError, send_test

    try:
        return await send_test(request.app.state.db, get_settings(), tenant_id, user_id, ctx.code)
    except SendForbiddenError:
        raise HTTPException(
            403, "An active administrator with a valid email address is required"
        ) from None
    except Exception:
        raise HTTPException(503, "The buying sheet test email could not be sent") from None
