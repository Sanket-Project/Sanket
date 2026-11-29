"""Planning settings endpoints (spec: one set of planning settings).

GET shows the settings ordering and forecasting use; PUT (owner/admin) writes
the horizon to the industry profile and the rest to Tenant.settings["planning"].
"""

from __future__ import annotations

import structlog
from fastapi import APIRouter, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError
from app.core.rbac import require_admin
from app.models.tenant import Tenant
from app.routers.industry_router import TenantId
from app.schemas.planning import PlanningConfig, PlanningConfigUpdate, load_planning_rules
from app.services.industry_config import get_or_create_profile, resolve_effective_config

log = structlog.get_logger(__name__)

router = APIRouter(prefix="/planning", tags=["planning"])


async def _current(session: AsyncSession, tenant: Tenant) -> PlanningConfig:
    effective = await resolve_effective_config(session, tenant.id, tenant.industry.value)
    rules = load_planning_rules(tenant.settings)
    return PlanningConfig(
        **rules.model_dump(),
        horizon_weeks=effective.effective_horizon,
        industry_default_horizon_weeks=effective.base.default_horizon_weeks,
        saved="planning" in (tenant.settings or {}),
    )


@router.get("/config", response_model=PlanningConfig)
async def get_config(request: Request, tenant_id: TenantId) -> PlanningConfig:
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        return await _current(session, tenant)


@router.put("/config", response_model=PlanningConfig)
async def update_config(
    body: PlanningConfigUpdate,
    request: Request,
    tenant_id: TenantId,
    _rbac: None = require_admin,
) -> PlanningConfig:
    async with request.app.state.db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise AuthenticationError()
        if body.horizon_weeks is not None:
            profile = await get_or_create_profile(session, tenant.id, tenant.industry)
            profile.custom_horizon_weeks = body.horizon_weeks
        changes = {
            key: value
            for key, value in (("service_level", body.service_level), ("review_cadence", body.review_cadence))
            if value is not None
        }
        rules = load_planning_rules(tenant.settings).model_copy(update=changes)
        settings = dict(tenant.settings or {})
        settings["planning"] = rules.model_dump(mode="json")
        tenant.settings = settings
        await session.flush()
        result = await _current(session, tenant)
    log.info("planning.config.updated", tenant_id=str(tenant_id))
    return result
