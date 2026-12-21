"""The per-tenant path runs as sanket_app under RLS, scoped to the URL's tenant (spec §5.5)."""

from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.services.admin.tenant_scope import TenantRef, bind_tenant, tenant_session
from tests.platform_fixtures import operator_tenant, seed_customer  # noqa: F401


def _request(db):
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db)))


async def test_tenant_session_sees_only_the_url_tenant(app_role_db, seed_customer):
    a = await seed_customer(users=2)
    b = await seed_customer(users=3)

    async with tenant_session(_request(app_role_db), a.tenant_id) as (session, ref):
        assert isinstance(ref, TenantRef)
        assert ref.id == a.tenant_id
        assert ref.slug == a.slug
        assert ref.industry == "fashion"
        users = await session.scalar(text("SELECT count(*) FROM users"))
        tenants = (await session.execute(text("SELECT id FROM tenants"))).scalars().all()
    assert users == 2
    assert tenants == [a.tenant_id]

    async with tenant_session(_request(app_role_db), b.tenant_id) as (session, ref):
        assert await session.scalar(text("SELECT count(*) FROM users")) == 3
        assert ref.id == b.tenant_id


async def test_tenant_session_refuses_operator_and_unknown(app_role_db, operator_tenant):
    for tenant_id in (operator_tenant, uuid.uuid4()):
        with pytest.raises(HTTPException) as caught:
            async with tenant_session(_request(app_role_db), tenant_id):
                pass  # pragma: no cover - never entered
        assert caught.value.status_code == 404
        assert caught.value.detail == "Not Found"


async def test_bind_tenant_scopes_an_open_transaction(app_role_db, seed_customer):
    a = await seed_customer(users=2)
    await seed_customer(users=1)
    async with app_role_db.session() as session:
        assert await session.scalar(text("SELECT count(*) FROM users")) == 0
        ref = await bind_tenant(session, a.tenant_id)
        assert ref is not None
        assert ref.id == a.tenant_id
        assert await session.scalar(text("SELECT count(*) FROM users")) == 2
    async with app_role_db.session() as session:
        assert await bind_tenant(session, uuid.uuid4()) is None
