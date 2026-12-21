"""The /api/v1/admin router. Every route inherits require_platform_admin by construction."""

from fastapi import APIRouter, Depends

from app.core.platform_authz import require_platform_admin
from app.routers.admin import audit as audit_routes
from app.routers.admin import customer as customer_routes
from app.routers.admin import health as health_routes
from app.routers.admin import notifications as notification_routes
from app.routers.admin import overview as overview_routes
from app.routers.admin import search as search_routes
from app.routers.admin import session as session_routes
from app.routers.admin import support as support_routes
from app.routers.admin import tenants as tenant_routes


def build_admin_router() -> APIRouter:
    router = APIRouter(prefix="/admin", dependencies=[Depends(require_platform_admin)])
    router.include_router(session_routes.router)
    router.include_router(health_routes.router)
    router.include_router(tenant_routes.router)
    router.include_router(customer_routes.router)
    router.include_router(support_routes.router)
    router.include_router(audit_routes.router)
    router.include_router(overview_routes.router)
    router.include_router(search_routes.router)
    router.include_router(notification_routes.router)
    return router
