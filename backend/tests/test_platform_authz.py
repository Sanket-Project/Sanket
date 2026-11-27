"""Every admin request resolves a platform principal in the database (spec §4.5, §4.6)."""

from __future__ import annotations

import uuid
from typing import Annotated

import pytest
import pytest_asyncio
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.core.platform_authz import (
    PERMISSIONS,
    PlatformAccessError,
    PlatformPrincipal,
    require_permission,
    require_platform_admin,
)
from tests.platform_fixtures import customer_headers, make_operator, operator_headers, operator_tenant  # noqa: F401

PROBE = "/api/v1/admin/_probe"


@pytest_asyncio.fixture
async def probe_client(setup_schema, monkeypatch):
    """The real app plus probe routes that need specific permissions."""
    from app.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("PUBLIC_SIGNUP_ENABLED", "true")
    get_settings.cache_clear()
    app = create_app()

    async def _access_error(request, exc):
        return JSONResponse(status_code=403, content={"detail": exc.detail, "code": exc.code})

    app.add_exception_handler(PlatformAccessError, _access_error)
    router = APIRouter(prefix="/api/v1/admin/_probe", dependencies=[Depends(require_platform_admin)])

    @router.get("/read")
    async def read(p: Annotated[PlatformPrincipal, Depends(require_permission("platform:read"))]):
        return {"role": p.role}

    @router.post("/write")
    async def write(p: Annotated[PlatformPrincipal, Depends(require_permission("tenants:write"))]):
        return {"role": p.role}

    @router.post("/archive")
    async def archive(p: Annotated[PlatformPrincipal, Depends(require_permission("tenants:archive"))]):
        return {"role": p.role}

    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        async with app.router.lifespan_context(app):
            yield ac
    get_settings.cache_clear()


def test_permission_matrix_matches_the_spec():
    assert PERMISSIONS == {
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


def test_principals_cannot_be_constructed_outside_the_dependency():
    with pytest.raises(TypeError):
        PlatformPrincipal(user_id=uuid.uuid4(), tenant_id=uuid.uuid4(), email="x", full_name="x",
                          role="super_admin", mfa_required=False, mfa_satisfied=True)


def test_unknown_permissions_are_a_programming_error():
    with pytest.raises(ValueError):
        require_permission("tenants:delete")


@pytest.mark.parametrize(("role", "write", "archive"), [
    ("support", 403, 403), ("admin", 200, 403), ("super_admin", 200, 200)])
async def test_roles_follow_the_matrix(probe_client, operator_headers, role, write, archive):
    _, headers = await operator_headers(role)
    assert (await probe_client.get(f"{PROBE}/read", headers=headers)).status_code == 200
    denied = await probe_client.post(f"{PROBE}/write", headers=headers)
    assert denied.status_code == write
    if write == 403:
        assert denied.json() == {"detail": "Your platform role does not allow this", "code": "permission_denied"}
    assert (await probe_client.post(f"{PROBE}/archive", headers=headers)).status_code == archive


@pytest.mark.parametrize("variant", ["no_role", "inactive_role"])
async def test_operator_without_an_active_role_gets_not_found(probe_client, operator_headers, variant):
    _, headers = await operator_headers(
        None if variant == "no_role" else "admin", active=variant != "inactive_role"
    )
    response = await probe_client.get(f"{PROBE}/read", headers=headers)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


async def test_customer_owner_gets_not_found_and_leaves_a_denied_event(probe_client, customer_headers, db_session):
    _, user_id, headers = await customer_headers("owner")
    response = await probe_client.get(f"{PROBE}/read", headers=headers)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}
    denied = await db_session.scalar(text(
        "SELECT count(*) FROM platform_audit_events WHERE actor_user_id = :u AND outcome = 'denied'"
    ), {"u": user_id})
    assert denied == 1


async def test_mfa_blocks_everything_but_me_until_a_second_factor(probe_client, operator_headers, monkeypatch):
    from app.config import get_settings
    from app.core.firebase_auth import get_verifier
    from app.middleware import tenant_context

    _, headers = await operator_headers("admin")
    monkeypatch.setenv("PLATFORM_ADMIN_REQUIRE_MFA", "true")
    get_settings.cache_clear()
    try:
        blocked = await probe_client.get(f"{PROBE}/read", headers=headers)
        assert blocked.status_code == 403
        assert blocked.json() == {"detail": "Multi-factor authentication is required", "code": "mfa_required"}

        real = get_verifier()

        class WithSecondFactor:
            def verify(self, token):
                identity = real.verify(token)
                identity["second_factor"] = "totp"
                return identity

        monkeypatch.setattr(tenant_context, "get_verifier", lambda: WithSecondFactor())
        assert (await probe_client.get(f"{PROBE}/read", headers=headers)).status_code == 200
    finally:
        monkeypatch.delenv("PLATFORM_ADMIN_REQUIRE_MFA")
        get_settings.cache_clear()
