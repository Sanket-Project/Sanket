from __future__ import annotations

import uuid
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, Request

from app.core.exceptions import AuthenticationError, IndustryNotEnabledError
from app.models.enums import IndustryCode
from app.services.industry_context import INDUSTRY_REGISTRY, IndustryContext, get_industry_context

log = structlog.get_logger(__name__)

router = APIRouter(tags=["industry"])


def require_auth(request: Request) -> None:
    if request.state.tenant_id is None:
        raise AuthenticationError()


def get_active_industry(request: Request) -> IndustryContext:
    """FastAPI dependency: resolve IndustryContext for the current request.

    Uses request.state.industry_code set by TenantContextMiddleware.
    Raises if the code is unrecognized or not licensed by the tenant.
    """
    require_auth(request)
    code = request.state.industry_code
    if code is None:
        raise AuthenticationError("Industry context missing from token")
    try:
        ctx = get_industry_context(code)
    except ValueError:
        raise IndustryNotEnabledError(code)
    return ctx


def get_tenant_id(request: Request) -> uuid.UUID:
    require_auth(request)
    return request.state.tenant_id


def get_user_id(request: Request) -> uuid.UUID:
    require_auth(request)
    return request.state.user_id


ActiveIndustry = Annotated[IndustryContext, Depends(get_active_industry)]
TenantId = Annotated[uuid.UUID, Depends(get_tenant_id)]
UserId = Annotated[uuid.UUID, Depends(get_user_id)]


@router.get("/industry/context")
async def current_industry_context(ctx: ActiveIndustry) -> dict:
    """Return the resolved industry configuration for the active workspace."""
    return {
        "code": ctx.code,
        "display_name": ctx.display_name,
        "default_horizon_weeks": ctx.default_horizon_weeks,
        "granularity_dimensions": ctx.granularity_dimensions,
        "required_signal_types": ctx.required_signal_types,
        "forecast_models": ctx.forecast_models,
        "optimization_models": ctx.optimization_models,
        "audit_level": ctx.audit_level,
        "is_gxp": ctx.is_gxp,
    }


@router.get("/industry/available")
async def list_available_industries() -> dict:
    """Return all industries known to the platform."""
    return {
        code: {
            "display_name": ctx.display_name,
            "default_horizon_weeks": ctx.default_horizon_weeks,
            "audit_level": ctx.audit_level,
        }
        for code, ctx in INDUSTRY_REGISTRY.items()
    }
