"""Model release operations for the authenticated workspace and industry."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request

from app.core.rbac import require_admin_db, require_owner_db
from app.routers.industry_router import ActiveIndustry, TenantId, UserId
from app.services import release_admin as releases

router = APIRouter(prefix="/release-admin", tags=["release-admin"], dependencies=[require_admin_db])


async def _scope(
    request: Request, tenant: TenantId, industry: ActiveIndustry, actor: UserId
) -> releases.Scope:
    scope = releases.Scope(tenant, industry.code, actor)
    await releases.check_industry(request, scope)
    return scope


Scoped = Annotated[releases.Scope, Depends(_scope)]


@router.get("/overview")
async def overview(request: Request, scope: Scoped) -> dict:
    return await releases.overview(request, scope)


@router.get("/models")
async def models(request: Request, scope: Scoped) -> dict:
    return await releases.list_models(request, scope)


@router.get("/jobs")
async def jobs(request: Request, scope: Scoped) -> dict:
    return await releases.list_jobs(request, scope)


@router.post("/jobs", status_code=202)
async def queue_job(request: Request, scope: Scoped, command: releases.QueueCommand) -> dict:
    return await releases.queue_job(request, scope, command)


@router.post("/jobs/{job_id}/retry", status_code=202)
async def retry_job(
    request: Request, scope: Scoped, job_id: UUID, command: releases.Command
) -> dict:
    return await releases.queue_job(request, scope, command, retry_id=job_id)


@router.post("/promote", dependencies=[require_owner_db])
async def promote(request: Request, scope: Scoped, command: releases.PromoteCommand) -> dict:
    return await releases.activate(request, scope, command)


@router.post("/rollback", dependencies=[require_owner_db])
async def rollback(request: Request, scope: Scoped, command: releases.ActivationCommand) -> dict:
    return await releases.activate(request, scope, command)


@router.get("/lineage")
async def lineage(request: Request, scope: Scoped) -> dict:
    return await releases.lineage(request, scope)


@router.get("/audits")
async def audits(request: Request, scope: Scoped) -> dict:
    return {"audits": await releases.list_audits(request, scope)}
