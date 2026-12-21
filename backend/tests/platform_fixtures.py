"""Fixtures for platform-console tests.

The schema allows exactly one operator workspace, and the test database lives
for the whole session, so `operator_tenant` creates it once and reuses it.
Each test gets fresh operator users. Import the fixtures you need into the test
module, for example `from tests.platform_fixtures import operator_headers  # noqa: F401`.
"""

from __future__ import annotations

import json
import os
import uuid
from dataclasses import dataclass
from typing import Literal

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
            {
                "id": user_id,
                "t": operator_tenant,
                "e": email,
                "h": hash_password(OPERATOR_PASSWORD, get_settings()),
            },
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
            json={
                "email": email,
                "password": OPERATOR_PASSWORD,
                "tenant_slug": get_settings().platform_operator_tenant_slug,
            },
        )
        assert response.status_code == 200, response.text
        return user_id, {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _headers


@pytest_asyncio.fixture
async def customer_headers(client, db_session, make_tenant):
    async def _headers(role: str):
        tenant_id = await make_tenant()
        slug = await db_session.scalar(
            text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant_id}
        )
        user_id = uuid.uuid4()
        email = f"{role}-{user_id.hex[:12]}@customer-example.com"
        await db_session.execute(
            text(
                "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
                "active_industry, is_active) VALUES (:id, :t, :e, :h, 'Synthetic customer', "
                "CAST(:role AS user_role), 'fashion', TRUE)"
            ),
            {
                "id": user_id,
                "t": tenant_id,
                "e": email,
                "role": role,
                "h": hash_password(OPERATOR_PASSWORD, get_settings()),
            },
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


@pytest_asyncio.fixture
async def platform_client(setup_schema, db_session, monkeypatch):
    """An app whose platform engine connects as sanket_platform_read, so
    cross-customer reads work as they will in production."""
    from httpx import ASGITransport, AsyncClient
    from sqlalchemy.engine import make_url

    from app.main import create_app
    from app.services.admin import platform_read

    password = uuid.uuid4().hex
    await db_session.execute(text(f"ALTER ROLE sanket_platform_read PASSWORD '{password}'"))
    await db_session.commit()
    url = make_url(os.environ["DATABASE_URL"]).set(
        username="sanket_platform_read", password=password
    )
    monkeypatch.setenv("PLATFORM_DATABASE_URL", url.render_as_string(hide_password=False))
    monkeypatch.setenv("PUBLIC_SIGNUP_ENABLED", "true")
    monkeypatch.setenv("SANDBOX_ENABLED", "true")
    get_settings.cache_clear()
    platform_read.clear_cache()
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        async with app.router.lifespan_context(app):
            assert app.state.platform_read_problems == [], app.state.platform_read_problems
            yield ac
    platform_read.clear_cache()
    get_settings.cache_clear()


@pytest_asyncio.fixture
async def platform_operator_headers(platform_client, make_operator):
    """Like ``operator_headers``, but signed in through ``platform_client``."""

    async def _headers(role: str | None = "admin", *, active: bool = True):
        user_id, email = await make_operator(role, active=active)
        response = await platform_client.post(
            "/api/v1/auth/dev-login",
            json={
                "email": email,
                "password": OPERATOR_PASSWORD,
                "tenant_slug": get_settings().platform_operator_tenant_slug,
            },
        )
        assert response.status_code == 200, response.text
        return user_id, {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _headers


@dataclass(frozen=True)
class SeededCustomer:
    tenant_id: uuid.UUID
    slug: str
    display_name: str
    owner_user_id: uuid.UUID | None
    owner_email: str | None
    connection_id: uuid.UUID | None
    audit_id: int | None


_ACCOUNT_KIND = {"customer": "customer", "internal": "internal", "sandbox_like": "sandbox"}


@pytest_asyncio.fixture
async def seed_customer(db_session):
    """Seed one customer workspace with exactly the facts a test names.

    Seeds through the superuser session: it is test setup, not a proof of RLS.
    Product names and integration secrets carry CANARY markers so tests can
    assert they never leave a cross-customer route.
    """

    async def _seed(
        *,
        industry: str = "fashion",
        kind: Literal["customer", "internal", "sandbox_like"] = "customer",
        status: str = "active",
        created_days_ago: int = 0,
        users: int = 1,
        last_login_days_ago: int | None = 1,
        subscription: Literal["active", "trialing", "past_due"] | None = "active",
        plan_price_cents: int = 0,
        billing_interval: str = "month",
        period_end_days: int = 30,
        contract_reference: str | None = None,
        skus: int = 0,
        sales_weeks: int = 0,
        integration_status: str | None = None,
        failed_job: bool = False,
        stale_job: bool = False,
        pending_invite: bool = False,
        signals: int = 0,
    ) -> SeededCustomer:
        tenant_id = uuid.uuid4()
        tag = tenant_id.hex[:10]
        slug = f"seed-{tag}"
        display_name = f"Seeded customer {tag}"
        await db_session.execute(
            text(
                "INSERT INTO tenants (id, slug, display_name, tier, status, industry, account_kind, "
                "created_at) VALUES (:id, :slug, :name, 'growth', CAST(:status AS tenant_status), "
                "CAST(:industry AS industry_code), CAST(:kind AS tenant_account_kind), "
                "now() - make_interval(days => :ago))"
            ),
            {
                "id": tenant_id,
                "slug": slug,
                "name": display_name,
                "status": status,
                "industry": industry,
                "kind": _ACCOUNT_KIND[kind],
                "ago": created_days_ago,
            },
        )

        owner_user_id: uuid.UUID | None = None
        owner_email: str | None = None
        for i in range(users):
            user_id = uuid.uuid4()
            email = f"user{i}-{tag}@customer-example.com"
            await db_session.execute(
                text(
                    "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, "
                    "active_industry, is_active, last_login_at) VALUES (:id, :t, :e, NULL, "
                    ":name, CAST(:role AS user_role), CAST(:industry AS industry_code), TRUE, "
                    "CASE WHEN CAST(:login AS integer) IS NULL THEN NULL "
                    "ELSE now() - make_interval(days => CAST(:login AS integer)) END)"
                ),
                {
                    "id": user_id,
                    "t": tenant_id,
                    "e": email,
                    "name": f"Seeded user {i}",
                    "role": "owner" if i == 0 else "analyst",
                    "industry": industry,
                    "login": last_login_days_ago,
                },
            )
            if i == 0:
                owner_user_id, owner_email = user_id, email

        if subscription is not None:
            plan_id = f"test-plan-{uuid.uuid4().hex[:8]}"
            await db_session.execute(
                text(
                    "INSERT INTO plans (id, display_name, tier, base_price_cents, billing_interval, "
                    "trial_days, included_quotas, overage_rates_cents, is_active) VALUES "
                    "(:id, :name, 'growth', :price, :interval, 0, '{}'::jsonb, '{}'::jsonb, TRUE)"
                ),
                {
                    "id": plan_id,
                    "name": f"Test plan {plan_id[-8:]}",
                    "price": plan_price_cents,
                    "interval": billing_interval,
                },
            )
            metadata = (
                json.dumps({"contract": {"reference": contract_reference}})
                if contract_reference is not None
                else "{}"
            )
            await db_session.execute(
                text(
                    "INSERT INTO subscriptions (id, tenant_id, plan_id, status, current_period_start, "
                    "current_period_end, cancel_at_period_end, metadata) VALUES (:id, :t, :plan, "
                    "CAST(:status AS subscription_status), now() - interval '1 day', "
                    "now() + make_interval(days => :end), FALSE, CAST(:meta AS jsonb))"
                ),
                {
                    "id": uuid.uuid4(),
                    "t": tenant_id,
                    "plan": plan_id,
                    "status": subscription,
                    "end": period_end_days,
                    "meta": metadata,
                },
            )

        sku_ids: list[uuid.UUID] = []
        for i in range(skus):
            product_id, sku_id = uuid.uuid4(), uuid.uuid4()
            await db_session.execute(
                text(
                    "INSERT INTO products (id, tenant_id, industry, name, category) VALUES "
                    "(:id, :t, CAST(:industry AS industry_code), :name, 'Seeded')"
                ),
                {
                    "id": product_id,
                    "t": tenant_id,
                    "industry": industry,
                    "name": f"CANARY-SKU-NAME-{i}",
                },
            )
            await db_session.execute(
                text(
                    "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES "
                    "(:id, :t, :p, CAST(:industry AS industry_code), :code)"
                ),
                {
                    "id": sku_id,
                    "t": tenant_id,
                    "p": product_id,
                    "industry": industry,
                    "code": f"SKU-{i}",
                },
            )
            sku_ids.append(sku_id)

        for sku_id in sku_ids:
            for week in range(sales_weeks):
                await db_session.execute(
                    text(
                        "INSERT INTO historical_sales (tenant_id, sku_id, industry, sale_time, "
                        "units_sold) VALUES (:t, :s, CAST(:industry AS industry_code), "
                        "now() - make_interval(weeks => :w), 3)"
                    ),
                    {"t": tenant_id, "s": sku_id, "industry": industry, "w": week},
                )

        audit_id: int | None = None
        if skus > 0:
            audit_id = await db_session.scalar(
                text(
                    "INSERT INTO audit_log (tenant_id, user_id, industry, action, entity_type, "
                    "entity_id, new_value) VALUES (:t, :u, CAST(:industry AS industry_code), "
                    "'import.confirmed', 'import', :entity, CAST(:new AS jsonb)) RETURNING id"
                ),
                {
                    "t": tenant_id,
                    "u": owner_user_id,
                    "industry": industry,
                    "entity": str(uuid.uuid4()),
                    "new": json.dumps({"rows": skus}),
                },
            )

        connection_id: uuid.UUID | None = None
        if integration_status is not None:
            connection_id = uuid.uuid4()
            failing = integration_status == "error"
            await db_session.execute(
                text(
                    "INSERT INTO integration_connections (id, tenant_id, provider, status, "
                    "access_token_encrypted, target_industry, last_sync_stats, state, error_code, "
                    "error_message) VALUES (:id, :t, 'shopify', :status, 'CANARY-TOKEN', "
                    "CAST(:industry AS industry_code), '{}'::jsonb, '{}'::jsonb, :code, :message)"
                ),
                {
                    "id": connection_id,
                    "t": tenant_id,
                    "status": integration_status,
                    "industry": industry,
                    "code": "auth_expired" if failing else None,
                    "message": "CANARY-ERROR-TEXT" if failing else None,
                },
            )

        jobs: list[tuple[str, int]] = []
        if failed_job:
            jobs.append(("failed", 60))
        if stale_job:
            jobs.append(("pending", 30))
        for job_status, age in jobs:
            await db_session.execute(
                text(
                    "INSERT INTO forecast_runs (id, tenant_id, industry, horizon_weeks, status, "
                    "created_at, started_at, completed_at) VALUES (:id, :t, "
                    "CAST(:industry AS industry_code), 12, :status, "
                    "now() - make_interval(mins => :age), now() - make_interval(mins => :age), "
                    "CASE WHEN :status = 'failed' THEN now() - make_interval(mins => :age) END)"
                ),
                {
                    "id": uuid.uuid4(),
                    "t": tenant_id,
                    "industry": industry,
                    "status": job_status,
                    "age": age,
                },
            )

        if pending_invite:
            await db_session.execute(
                text(
                    "INSERT INTO invites (id, tenant_id, email, role, status, token_hash, "
                    "expires_at) VALUES (:id, :t, :e, 'viewer', 'pending', :h, "
                    "now() + interval '7 days')"
                ),
                {
                    "id": uuid.uuid4(),
                    "t": tenant_id,
                    "e": f"invitee-{tag}@customer-example.com",
                    "h": uuid.uuid4().hex,
                },
            )

        for i in range(signals):
            await db_session.execute(
                text(
                    "INSERT INTO external_signals (id, tenant_id, industry, signal_type, status, "
                    "source_name, effective_at) VALUES (:id, :t, CAST(:industry AS industry_code), "
                    "'weather', 'pending', :source, now() - make_interval(days => :i))"
                ),
                {
                    "id": uuid.uuid4(),
                    "t": tenant_id,
                    "industry": industry,
                    "source": f"Seeded source {i}",
                    "i": i,
                },
            )

        await db_session.commit()
        return SeededCustomer(
            tenant_id, slug, display_name, owner_user_id, owner_email, connection_id, audit_id
        )

    return _seed
