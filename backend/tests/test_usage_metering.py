"""Usage metering: every authenticated API request is recorded, tagged by module.

Drives the middleware directly so each test controls exactly which requests
were seen before a flush.
"""

from __future__ import annotations

from types import SimpleNamespace

from sqlalchemy import text
from starlette.requests import Request
from starlette.responses import Response

from app.core.modules import MODULE_BY_PREFIX, MODULE_NAMES, module_for_path
from app.main import create_app
from app.middleware.usage_metering import UsageMeteringMiddleware
from app.services.admin import platform_read
from tests.platform_fixtures import platform_db  # noqa: F401


async def _ok_app(scope, receive, send):  # pragma: no cover - never called directly
    raise AssertionError("the middleware is driven through dispatch")


async def _ok(_request: Request) -> Response:
    return Response("ok")


def _request(path: str, tenant_id) -> Request:
    scope = {
        "type": "http",
        "method": "GET",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": [],
        "state": {"tenant_id": tenant_id},
    }
    return Request(scope)


def _middleware() -> UsageMeteringMiddleware:
    return UsageMeteringMiddleware(app=_ok_app, flush_every=1000, flush_interval_s=3600)


async def _drive(app_role_db, tenant_id, *paths: str) -> None:
    mw = _middleware()
    for path in paths:
        await mw.dispatch(_request(path, tenant_id), _ok)
    await mw._flush(SimpleNamespace(state=SimpleNamespace(db=app_role_db)))


async def test_an_authenticated_product_read_is_metered(app_role_db, make_tenant, db_session):
    tenant = await make_tenant()
    await _drive(app_role_db, tenant, "/api/v1/products")
    count = await db_session.scalar(
        text("SELECT count(*) FROM usage_events WHERE tenant_id = :t AND meter = 'api_request'"),
        {"t": tenant},
    )
    assert count == 1


async def _events(db_session, tenant_id) -> list[dict]:
    rows = await db_session.execute(
        text(
            "SELECT quantity, metadata FROM usage_events "
            "WHERE tenant_id = :t AND meter = 'api_request' ORDER BY metadata->>'module'"
        ),
        {"t": tenant_id},
    )
    return [{"quantity": int(r.quantity), "metadata": r.metadata} for r in rows]


def test_module_for_path_uses_the_longest_whole_segment_prefix():
    assert module_for_path("/api/v1/integrations/upload/analyze") == "imports"
    assert module_for_path("/api/v1/integrations/shopify/sync") == "integrations"
    assert module_for_path("/api/v1/integrationsx") == "other"
    assert module_for_path("/api/v1/skus/123") == "catalog"
    assert module_for_path("/api/v1/admin/overview") is None
    assert module_for_path("/health") is None


def test_every_mounted_api_segment_has_an_explicit_module():
    from tests.test_admin_route_guard import _all_routes

    segments = {
        p.split("/")[3] for _, p in _all_routes(create_app().routes) if p.startswith("/api/v1/")
    }
    missing = sorted(s for s in segments - {"admin", "health"} if s not in MODULE_BY_PREFIX)
    assert missing == []
    assert set(MODULE_BY_PREFIX.values()) <= MODULE_NAMES


async def test_requests_are_tagged_by_module(app_role_db, make_tenant, db_session):
    tenant = await make_tenant()
    await _drive(app_role_db, tenant, "/api/v1/products", "/api/v1/forecasts/x")
    assert await _events(db_session, tenant) == [
        {"quantity": 1, "metadata": {"batched": True, "module": "catalog"}},
        {"quantity": 1, "metadata": {"batched": True, "module": "forecasts"}},
    ]


async def test_admin_and_free_paths_are_not_metered(app_role_db, make_tenant, db_session):
    tenant = await make_tenant()
    await _drive(app_role_db, tenant, "/api/v1/admin/overview", "/", "/health/detailed", "/livez")
    assert await _events(db_session, tenant) == []


async def test_module_usage_reads_the_tag(app_role_db, platform_db, make_tenant):
    tenant = await make_tenant()
    await _drive(app_role_db, tenant, "/api/v1/skus/abc")
    rows = await platform_read.execute_read_only(
        platform_db.platform_engine,
        "SELECT * FROM sanket_platform_module_usage(30) WHERE tenant_id = :t",
        {"t": tenant},
    )
    assert [(r["tenant_id"], r["module"], int(r["requests"])) for r in rows] == [
        (tenant, "catalog", 1)
    ]
