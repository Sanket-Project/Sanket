"""The real app role cannot enable a cross-tenant session with a custom GUC."""
from __future__ import annotations

import json
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.test_rls_isolation import _enter_tenant, _seed_tenant


async def test_old_bypass_setting_does_not_expand_app_visibility(rls_engine):
    suffix = uuid.uuid4().hex[:8]
    async with rls_engine.begin() as conn:
        tenant_a = await _seed_tenant(conn, f"cap-a-{suffix}")
        await _seed_tenant(conn, f"cap-b-{suffix}")
    async with rls_engine.begin() as conn:
        await _enter_tenant(conn, tenant_a)
        await conn.execute(text("SELECT set_config('app.bypass_rls','true',true)"))
        rows = (await conn.execute(text("SELECT tenant_id FROM products"))).scalars().all()
        assert rows
        assert all(row == tenant_a for row in rows)


async def test_app_lookup_returns_only_exact_tenant_identity(rls_engine):
    suffix = uuid.uuid4().hex[:8]
    slug = f"lookup-{suffix}"
    async with rls_engine.begin() as conn:
        tid = await _seed_tenant(conn, slug)
    async with rls_engine.begin() as conn:
        await conn.execute(text("SET LOCAL ROLE sanket_app"))
        assert await conn.scalar(text("SELECT sanket_resolve_tenant('slug',:key)"), {"key": slug}) == tid
        assert await conn.scalar(text("SELECT sanket_resolve_tenant('slug','%')")) is None
        assert (await conn.execute(text("SELECT id FROM tenants"))).all() == []


async def test_app_cannot_assume_lookup_owner_or_call_scheduler(app_role_db):
    with pytest.raises(DBAPIError):
        async with app_role_db.session() as session:
            await session.execute(text("SET LOCAL ROLE sanket_identity_lookup"))
    with pytest.raises(DBAPIError):
        async with app_role_db.session() as session:
            await session.execute(text("SELECT * FROM sanket_worker_tenants('shopify')"))


async def test_capability_owner_is_not_privileged_and_cannot_read_passwords(rls_engine):
    async with rls_engine.begin() as conn:
        role = (await conn.execute(text("SELECT rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname='sanket_identity_lookup'"))).one()
        assert role == (False, False, False)
    async def read_password():
        async with rls_engine.begin() as conn:
            await conn.execute(text("SET LOCAL ROLE sanket_identity_lookup"))
            await conn.execute(text("SELECT password_hash FROM users"))
    with pytest.raises(DBAPIError):
        await read_password()


async def test_runtime_rejects_accidental_capability_membership(app_role_db, db_session):
    await db_session.execute(text("GRANT sanket_identity_lookup TO sanket_app"))
    await db_session.commit()
    try:
        with pytest.raises(RuntimeError, match="capability|ownership"):
            await app_role_db.assert_tenant_isolation_enforced(strict=True)
    finally:
        await db_session.execute(text("REVOKE sanket_identity_lookup FROM sanket_app"))
        await db_session.commit()


async def test_signup_and_login_work_with_real_app_role(client, app_role_db):
    app = client._transport.app
    original_db = app.state.db
    app.state.db = app_role_db
    suffix = uuid.uuid4().hex[:10]
    email = f"cap-{suffix}@example.com"
    slug = f"cap-{suffix}"
    try:
        response = await client.post("/api/v1/auth/signup", json={
            "email": email, "password": "StrongPass123!", "name": "Capability Test",
            "tenant_slug": slug, "industry": "fashion",
        })
        assert response.status_code == 201, response.text
        login = await client.post("/api/v1/auth/dev-login", json={
            "email": email, "password": "StrongPass123!", "tenant_slug": slug,
        })
        assert login.status_code == 200, login.text
        token = login.json()["access_token"]
        session = await client.post("/api/v1/auth/session", headers={"Authorization": f"Bearer {token}"})
        assert session.status_code == 200, session.text
        assert session.json()["tenant_id"] == response.json()["tenant_id"]
    finally:
        app.state.db = original_db


@pytest.mark.parametrize("event", [
    {"sku": "UNKNOWN-SKU", "quantity": 2, "timestamp": "2026-08-24T10:00:00Z"},
    {"sku": "KNOWN-SKU", "quantity": 2.5, "timestamp": "2026-08-24T10:00:00Z"},
    {"sku": "KNOWN-SKU", "quantity": 2},
])
async def test_push_rejects_invalid_facts_honestly(client, app_role_db, db_session, make_tenant, event):
    from app.models.enums import IndustryCode
    from app.routers.integrations_hub import _hash_token
    from app.services.integrations.file_import import import_rows
    test_tenant_id = await make_tenant()
    await import_rows(
        db=app_role_db, tenant_id=test_tenant_id, industry=IndustryCode.fashion,
        kind="products", headers=["sku", "name"], records=[{"sku": "KNOWN-SKU", "name": "Explicit catalogue"}],
    )
    token = f"push-cap-{uuid.uuid4().hex}"
    await db_session.execute(text("""INSERT INTO integration_connections
        (id,tenant_id,provider,status,target_industry,state,last_sync_stats)
        VALUES (:id,:tid,'webhooks','connected','fashion',CAST(:state AS jsonb),'{}')"""),
        {"id": uuid.uuid4(), "tid": test_tenant_id, "state": json.dumps({"config": {"push_token_sha256": _hash_token(token)}})})
    await db_session.commit()
    app = client._transport.app
    original = app.state.db
    app.state.db = app_role_db
    try:
        response = await client.post("/api/v1/integrations/ingest", headers={"X-Sanket-Token": token}, json=event)
        assert response.status_code == 400, response.text
        assert response.json()["detail"]
    finally:
        app.state.db = original


async def test_ambiguous_legacy_email_cannot_register_another_account(client, app_role_db, db_session, make_tenant):
    email = f"legacy-duplicate-{uuid.uuid4().hex[:10]}@example.com"
    for _ in range(2):
        tid = await make_tenant()
        await db_session.execute(text("""INSERT INTO users
            (id,tenant_id,email,full_name,role,is_active)
            VALUES (:id,:tid,:email,'Legacy identity','admin',true)"""),
            {"id": uuid.uuid4(), "tid": tid, "email": email})
        await db_session.commit()
    assert await app_role_db.lookup_tenant("email", email) is None
    app = client._transport.app
    original = app.state.db
    app.state.db = app_role_db
    try:
        response = await client.post("/api/v1/auth/signup", json={
            "email": email, "password": "StrongPass123!", "name": "Duplicate identity",
            "tenant_slug": f"duplicate-{uuid.uuid4().hex[:10]}", "industry": "fashion",
        })
        assert response.status_code == 409, response.text
    finally:
        app.state.db = original


async def test_scheduler_connection_is_discovery_only(app_role_db, db_session, make_tenant):
    from sqlalchemy.engine import make_url

    from app.core.database import Database
    enabled = await make_tenant()
    disabled = await make_tenant()
    await db_session.execute(
        text("UPDATE tenants SET settings=CAST(:settings AS jsonb) WHERE id=:tid"),
        {"tid": enabled, "settings": json.dumps({"notifications": {"whatsapp": {"enabled": True}}})},
    )
    password = uuid.uuid4().hex
    await db_session.execute(text(f"ALTER ROLE sanket_scheduler PASSWORD '{password}'"))
    await db_session.commit()
    scheduler_url = make_url(app_role_db._settings.database_url).set(username="sanket_scheduler", password=password)
    settings = app_role_db._settings.model_copy(update={"scheduler_database_url": scheduler_url.render_as_string(hide_password=False)})
    db = Database(settings)
    try:
        ids = await db.worker_tenant_ids("whatsapp")
        assert enabled in ids
        assert disabled not in ids
        with pytest.raises(DBAPIError):
            async with db._scheduler_engine.begin() as conn:
                await conn.execute(text("SELECT id FROM tenants"))
        await db_session.execute(text("GRANT SELECT ON products TO sanket_scheduler"))
        await db_session.commit()
        try:
            with pytest.raises(RuntimeError, match="scheduler"):
                await db.worker_tenant_ids("whatsapp")
        finally:
            await db_session.execute(text("REVOKE SELECT ON products FROM sanket_scheduler"))
            await db_session.commit()
    finally:
        await db.close()
