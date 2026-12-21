"""The CLI is the only way to grant platform roles; every change is audited (spec §4.3)."""

from __future__ import annotations

import os
import uuid

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.scripts import platform_admin as cli
from tests.platform_fixtures import operator_tenant  # noqa: F401

SLUG = "sanket-platform"


@pytest_asyncio.fixture
async def conn(setup_schema, operator_tenant):
    engine = create_async_engine(os.environ["DATABASE_URL"])
    async with engine.connect() as connection:
        transaction = await connection.begin()
        yield connection
        await transaction.rollback()
    await engine.dispose()


async def test_create_operator_workspace_is_idempotent(conn, operator_tenant):
    assert await cli.create_operator_workspace(conn, slug=SLUG) == operator_tenant
    assert await cli.create_operator_workspace(conn, slug=SLUG) == operator_tenant


async def test_a_second_operator_slug_is_refused(conn):
    with pytest.raises(cli.CliError, match="already exists"):
        await cli.create_operator_workspace(conn, slug="another-operator")


async def test_grant_creates_the_operator_and_audits(conn):
    email = f"ops-{uuid.uuid4().hex[:8]}@example.com"
    user_id = await cli.grant(conn, slug=SLUG, email=email, role="support", full_name="Ops Person")
    role = await conn.scalar(text("SELECT role::text FROM platform_admins WHERE user_id = :u"), {"u": user_id})
    events = (await conn.execute(text(
        "SELECT action, detail->>'cli_actor' FROM platform_audit_events WHERE target_id = :u"), {"u": str(user_id)})).all()
    assert role == "support"
    assert events[0][0] == "platform.admin.grant"
    assert events[0][1].startswith("cli:")
    await cli.grant(conn, slug=SLUG, email=email, role="admin", full_name="Ops Person")
    assert await conn.scalar(text("SELECT role::text FROM platform_admins WHERE user_id = :u"), {"u": user_id}) == "admin"


async def test_grant_refuses_an_email_used_by_a_customer(conn, make_tenant):
    tenant_id = await make_tenant()
    email = f"shared-{uuid.uuid4().hex[:8]}@example.com"
    await conn.execute(text(
        "INSERT INTO users (id, tenant_id, email, full_name, role, active_industry, is_active) "
        "VALUES (:id, :t, :e, 'Customer', 'owner', 'fashion', TRUE)"), {"id": uuid.uuid4(), "t": tenant_id, "e": email})
    with pytest.raises(cli.CliError, match="customer workspace"):
        await cli.grant(conn, slug=SLUG, email=email, role="admin", full_name="Ops")


async def test_grant_refuses_an_email_the_sign_in_page_rejects(conn):
    # Found in the live M1 check: '.test' is a reserved domain, so the API's
    # email validation refuses it and the operator could never sign in.
    with pytest.raises(cli.CliError, match="sign-in"):
        await cli.grant(conn, slug=SLUG, email="ops@sanket.test", role="support", full_name="Ops")


async def test_grant_refuses_an_unknown_role(conn):
    with pytest.raises(cli.CliError, match="role"):
        await cli.grant(conn, slug=SLUG, email="x@sanket.test", role="owner", full_name="X")


async def test_deactivate(conn):
    email = f"ops-{uuid.uuid4().hex[:8]}@example.com"
    user_id = await cli.grant(conn, slug=SLUG, email=email, role="admin", full_name="Ops")
    assert await cli.deactivate(conn, slug=SLUG, email=email) == user_id
    assert await conn.scalar(text("SELECT is_active FROM platform_admins WHERE user_id = :u"), {"u": user_id}) is False


async def test_set_kind_marks_internal_and_refuses_sandbox_and_operator(conn, make_tenant):
    tenant_id = await make_tenant()
    slug = await conn.scalar(text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant_id})
    assert await cli.set_kind(conn, slug=slug, kind="internal") == tenant_id
    assert await conn.scalar(text("SELECT account_kind::text FROM tenants WHERE id = :t"), {"t": tenant_id}) == "internal"
    for protected in ("sandbox", SLUG):
        with pytest.raises(cli.CliError):
            await cli.set_kind(conn, slug=protected, kind="customer")


def test_main_requires_the_migration_credential(monkeypatch, capsys):
    monkeypatch.delenv("MIGRATION_DATABASE_URL", raising=False)
    assert cli.main(["list"]) == 2
    assert "MIGRATION_DATABASE_URL" in capsys.readouterr().err


@pytest.mark.parametrize("app_env", ["staging", "production"])
def test_grant_refuses_a_dev_password_outside_development(monkeypatch, capsys, app_env):
    # dev-login answers 404 outside development, so a dev password there is a
    # credential nobody should hold: refuse before prompting or connecting.
    from types import SimpleNamespace

    monkeypatch.setenv("MIGRATION_DATABASE_URL", "postgresql+asyncpg://nobody:x@127.0.0.1:9/none")
    monkeypatch.setattr(
        cli,
        "get_settings",
        lambda: SimpleNamespace(app_env=app_env, platform_operator_tenant_slug=SLUG),
    )
    monkeypatch.setattr(
        cli.getpass, "getpass", lambda *_: pytest.fail("prompted for a dev password")
    )
    argv = ["grant", "--email", "ops@sanket-dev.com", "--role", "admin", "--name", "Ops"]
    assert cli.main([*argv, "--dev-password"]) == 2
    assert f"--dev-password is for development only, not {app_env}" in capsys.readouterr().err
