from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.security import hash_password

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _clear_login_attempts():
    """The in-process brute-force counter is module global — reset it between
    tests so per-IP failures from one test don't leak into the next."""
    from app.core import login_attempt

    login_attempt._in_process.clear()
    yield
    login_attempt._in_process.clear()


async def _seed_user(
    db: AsyncSession, tenant_id: uuid.UUID, email: str, password: str
) -> uuid.UUID:
    user_id = uuid.uuid4()
    settings = get_settings()
    await db.execute(
        text(
            """
            INSERT INTO users (id, tenant_id, email, password_hash,
                               full_name, role, active_industry, is_active)
            VALUES (:id, :tid, :email, :hash, 'Test User',
                    'admin', 'fashion', TRUE)
            """
        ),
        {
            "id": str(user_id),
            "tid": str(tenant_id),
            "email": email,
            "hash": hash_password(password, settings),
        },
    )
    await db.commit()
    return user_id


# ── /auth/dev-login (dev-fallback identity provider) ─────────────────────────


async def test_dev_login_success(
    client: AsyncClient, db_session: AsyncSession, test_tenant_id: uuid.UUID
) -> None:
    await _seed_user(db_session, test_tenant_id, "user@test.com", "Sup3rSecret!")
    r = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": "user@test.com",
            "password": "Sup3rSecret!",
            "tenant_slug": "test-tenant",
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["token_type"] == "bearer"
    assert body["active_industry"] == "fashion"
    assert body["role"] == "admin"
    assert body["email"] == "user@test.com"
    assert len(body["access_token"]) > 50


async def test_dev_login_wrong_password_returns_401(
    client: AsyncClient, db_session: AsyncSession, test_tenant_id: uuid.UUID
) -> None:
    await _seed_user(db_session, test_tenant_id, "user2@test.com", "RightPass1!")
    r = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": "user2@test.com",
            "password": "WrongPass1!",
            "tenant_slug": "test-tenant",
        },
    )
    assert r.status_code == 401
    assert "Invalid" in r.json()["detail"]


async def test_dev_login_unknown_tenant_returns_401(client: AsyncClient) -> None:
    r = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": "noone@nowhere.com",
            "password": "doesntmatter",
            "tenant_slug": "ghost-tenant",
        },
    )
    assert r.status_code == 401


async def test_dev_login_lockout_after_five_failures(
    client: AsyncClient, db_session: AsyncSession, test_tenant_id: uuid.UUID
) -> None:
    await _seed_user(db_session, test_tenant_id, "lockme@test.com", "CorrectHorse1!")
    payload = {
        "email": "lockme@test.com",
        "password": "WrongOne1!",
        "tenant_slug": "test-tenant",
    }
    for _ in range(5):
        r = await client.post("/api/v1/auth/dev-login", json=payload)
        assert r.status_code == 401
    # 6th attempt — now locked (per-account threshold is 5)
    r = await client.post("/api/v1/auth/dev-login", json=payload)
    assert r.status_code == 429
    assert "Retry-After" in r.headers


# ── /auth/session + middleware token verification ────────────────────────────


async def test_session_exchange_with_dev_token(
    client: AsyncClient, db_session: AsyncSession, test_tenant_id: uuid.UUID
) -> None:
    await _seed_user(db_session, test_tenant_id, "sess@test.com", "GoodPass123!")
    login = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": "sess@test.com",
            "password": "GoodPass123!",
            "tenant_slug": "test-tenant",
        },
    )
    token = login.json()["access_token"]
    r = await client.post(
        "/api/v1/auth/session", headers={"Authorization": f"Bearer {token}"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["email"] == "sess@test.com"
    assert r.json()["role"] == "admin"


async def test_protected_route_requires_token(client: AsyncClient) -> None:
    r = await client.get("/api/v1/industry/context")
    assert r.status_code == 401
    assert r.headers.get("www-authenticate") == "Bearer"


async def test_protected_route_rejects_tampered_token(client: AsyncClient) -> None:
    r = await client.get(
        "/api/v1/industry/context",
        headers={"Authorization": "Bearer not.a.valid.token"},
    )
    assert r.status_code == 401


async def test_industry_switch_to_unsubscribed_is_forbidden(
    client: AsyncClient, db_session: AsyncSession, test_tenant_id: uuid.UUID
) -> None:
    # test-tenant is subscribed to fashion/electronics/pharma, NOT agrocenter.
    await _seed_user(db_session, test_tenant_id, "switch@test.com", "GoodPass123!")
    login = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": "switch@test.com",
            "password": "GoodPass123!",
            "tenant_slug": "test-tenant",
        },
    )
    token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Allowed switch (electronics is subscribed) → not a 403
    ok = await client.get(
        "/api/v1/industry/context",
        headers={**headers, "X-Industry-Code": "electronics"},
    )
    assert ok.status_code != 403

    # Denied switch (agrocenter not subscribed) → 403
    denied = await client.get(
        "/api/v1/industry/context",
        headers={**headers, "X-Industry-Code": "agrocenter"},
    )
    assert denied.status_code == 403


async def test_security_headers_present(client: AsyncClient) -> None:
    r = await client.get("/api/v1/auth/config")
    assert r.status_code == 200
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert r.headers.get("X-Frame-Options") == "DENY"
    assert "Content-Security-Policy" in r.headers
