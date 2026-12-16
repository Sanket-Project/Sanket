"""Fixtures for platform-console tests.

The schema allows exactly one operator workspace, and the test database lives
for the whole session, so `operator_tenant` creates it once and reuses it.
Each test gets fresh operator users. Import the fixtures you need into the test
module, for example `from tests.platform_fixtures import operator_headers  # noqa: F401`.
"""

from __future__ import annotations

import uuid

import pytest_asyncio
from sqlalchemy import text

from app.config import get_settings
from app.core.security import hash_password

OPERATOR_PASSWORD = "OperatorPass123!"  # noqa: S105 - disposable test container only


@pytest_asyncio.fixture
async def operator_tenant(db_session) -> uuid.UUID:
    slug = get_settings().platform_operator_tenant_slug
    existing = await db_session.scalar(
        text("SELECT id FROM tenants WHERE slug = :slug"), {"slug": slug}
    )
    if existing is not None:
        # Migration round-trip tests downgrade below 0044 and upgrade again, which
        # re-adds account_kind with its 'customer' default. The workspace survives
        # under its slug, so restore its kind rather than insert a duplicate slug.
        await db_session.execute(
            text(
                "UPDATE tenants SET account_kind = 'operator' "
                "WHERE id = :id AND account_kind <> 'operator'"
            ),
            {"id": existing},
        )
        await db_session.commit()
        return existing
    tenant_id = uuid.uuid4()
    await db_session.execute(
        text(
            "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind) "
            "VALUES (:id, :slug, 'SANKET Platform', 'enterprise', 'active', 'fashion', 'operator')"
        ),
        {"id": tenant_id, "slug": slug},
    )
    await db_session.commit()
    return tenant_id


@pytest_asyncio.fixture
async def make_operator(db_session, operator_tenant):
    async def _make(role: str | None = "admin", *, active: bool = True) -> tuple[uuid.UUID, str]:
        user_id = uuid.uuid4()
        email = f"op-{user_id.hex[:12]}@sanket-ops.com"
        await db_session.execute(
            text(
                "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
                "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Synthetic operator', "
                "'owner', 'fashion', TRUE)"
            ),
            {"id": user_id, "t": operator_tenant, "e": email,
             "h": hash_password(OPERATOR_PASSWORD, get_settings())},
        )
        if role is not None:
            await db_session.execute(
                text(
                    "INSERT INTO platform_admins (user_id, role, is_active) "
                    "VALUES (:u, CAST(:r AS platform_role), :a)"
                ),
                {"u": user_id, "r": role, "a": active},
            )
        await db_session.commit()
        return user_id, email

    return _make


@pytest_asyncio.fixture
async def operator_headers(client, make_operator):
    async def _headers(role: str | None = "admin", *, active: bool = True):
        user_id, email = await make_operator(role, active=active)
        response = await client.post(
            "/api/v1/auth/dev-login",
            json={"email": email, "password": OPERATOR_PASSWORD,
                  "tenant_slug": get_settings().platform_operator_tenant_slug},
        )
        assert response.status_code == 200, response.text
        return user_id, {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _headers


@pytest_asyncio.fixture
async def customer_headers(client, db_session, make_tenant):
    async def _headers(role: str):
        tenant_id = await make_tenant()
        slug = await db_session.scalar(text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant_id})
        user_id = uuid.uuid4()
        email = f"{role}-{user_id.hex[:12]}@customer-example.com"
        await db_session.execute(
            text(
                "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
                "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Synthetic customer', "
                "CAST(:role AS user_role), 'fashion', TRUE)"
            ),
            {"id": user_id, "t": tenant_id, "e": email, "role": role,
             "h": hash_password(OPERATOR_PASSWORD, get_settings())},
        )
        await db_session.commit()
        response = await client.post(
            "/api/v1/auth/dev-login",
            json={"email": email, "password": OPERATOR_PASSWORD, "tenant_slug": slug},
        )
        assert response.status_code == 200, response.text
        return tenant_id, user_id, {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _headers


@pytest_asyncio.fixture
async def platform_db(app_role_db, db_session):
    """A Database whose platform engine connects as sanket_platform_read."""
    from sqlalchemy.engine import make_url

    from app.core.database import Database

    password = uuid.uuid4().hex
    await db_session.execute(text(f"ALTER ROLE sanket_platform_read PASSWORD '{password}'"))
    await db_session.commit()
    url = make_url(app_role_db._settings.database_url).set(
        username="sanket_platform_read", password=password
    )
    settings = app_role_db._settings.model_copy(
        update={"platform_database_url": url.render_as_string(hide_password=False)}
    )
    db = Database(settings)
    try:
        yield db
    finally:
        await db.close()
