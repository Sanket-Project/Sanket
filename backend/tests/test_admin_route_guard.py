"""Every /api/v1/admin route is invisible to anyone who is not a platform operator (spec §14)."""

from __future__ import annotations

import re
import uuid

import pytest
from fastapi.routing import APIRoute

from tests.platform_fixtures import (  # noqa: F401
    customer_headers,
    make_operator,
    operator_headers,
    operator_tenant,
)

ADMIN = "/api/v1/admin"
CUSTOMER_ROLES = ("owner", "admin", "analyst", "viewer", "api_service")


def _all_routes(routes):
    """Flatten FastAPI 0.137's nested _IncludedRouter objects into (methods, path).

    Walks the real routing table, so routes hidden from OpenAPI are covered too.
    """
    for route in routes:
        if isinstance(route, APIRoute):
            yield route.methods, route.path
        elif hasattr(route, "effective_route_contexts"):
            for context in route.effective_route_contexts():
                target = getattr(context, "starlette_route", None) or context
                path = getattr(context, "path", None) or getattr(target, "path", None)
                methods = getattr(context, "methods", None) or getattr(target, "methods", None)
                if path and methods:
                    yield set(methods), path


def admin_routes() -> list[tuple[str, str]]:
    from app.main import create_app

    routes = sorted({
        (method, path)
        for methods, path in _all_routes(create_app().routes)
        if path.startswith(ADMIN)
        for method in set(methods) - {"HEAD", "OPTIONS"}
    })
    assert routes, "no /api/v1/admin routes are mounted"
    return routes


def concrete(path: str) -> str:
    return re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)


async def test_admin_routes_require_a_token(client):
    for method, path in admin_routes():
        response = await client.request(method, concrete(path), json={})
        assert response.status_code == 401, (method, path, response.status_code)


@pytest.mark.parametrize("role", CUSTOMER_ROLES)
async def test_admin_routes_are_not_found_for_every_customer_role(client, customer_headers, role):
    _, _, headers = await customer_headers(role)
    for method, path in admin_routes():
        response = await client.request(method, concrete(path), headers=headers, json={})
        if role == "viewer" and method != "GET":
            # The tenant middleware refuses viewer writes before any router runs.
            assert response.status_code == 403, (method, path, response.status_code)
            assert "platform" not in response.text.lower()
        else:
            assert response.status_code == 404, (method, path, response.status_code, response.text)
            assert response.json() == {"detail": "Not Found"}
