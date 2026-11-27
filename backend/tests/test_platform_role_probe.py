"""The platform read connection must be discovery-only, like the scheduler's (spec §5.4)."""

from __future__ import annotations

import pytest
from sqlalchemy import text

from tests.platform_fixtures import platform_db  # noqa: F401


async def test_safe_role_has_no_problems(platform_db):
    assert await platform_db.platform_role_problems() == []


async def test_unset_url_is_reported(app_role_db):
    assert await app_role_db.platform_role_problems() == ["PLATFORM_DATABASE_URL is not configured"]


async def test_direct_table_grant_is_unsafe(platform_db, db_session):
    await db_session.execute(text("GRANT SELECT ON products TO sanket_platform_read"))
    await db_session.commit()
    try:
        problems = await platform_db.platform_role_problems()
    finally:
        await db_session.execute(text("REVOKE SELECT ON products FROM sanket_platform_read"))
        await db_session.commit()
    assert any("direct privileges" in p for p in problems)


async def test_app_role_membership_is_unsafe(platform_db, db_session):
    await db_session.execute(text("GRANT sanket_app TO sanket_platform_read"))
    await db_session.commit()
    try:
        problems = await platform_db.platform_role_problems()
    finally:
        await db_session.execute(text("REVOKE sanket_app FROM sanket_platform_read"))
        await db_session.commit()
    assert any("member of sanket_app" in p for p in problems)


async def test_missing_function_grant_is_reported(platform_db, db_session):
    await db_session.execute(text("REVOKE EXECUTE ON FUNCTION sanket_platform_models() FROM sanket_platform_read"))
    await db_session.commit()
    try:
        problems = await platform_db.platform_role_problems()
    finally:
        await db_session.execute(text("GRANT EXECUTE ON FUNCTION sanket_platform_models() TO sanket_platform_read"))
        await db_session.commit()
    assert any("public.sanket_platform_models()" in p for p in problems)


async def test_superuser_url_is_unsafe(app_role_db):
    import os

    from app.core.database import Database

    settings = app_role_db._settings.model_copy(update={"platform_database_url": os.environ["DATABASE_URL"]})
    db = Database(settings)
    try:
        problems = await db.platform_role_problems()
    finally:
        await db.close()
    assert any("SUPERUSER" in p for p in problems)


@pytest.mark.parametrize("role", ["sanket_platform_reader", "sanket_platform_writer", "sanket_platform_read"])
async def test_app_role_membership_in_platform_roles_aborts_startup(app_role_db, db_session, role):
    await db_session.execute(text(f"GRANT {role} TO sanket_app"))
    await db_session.commit()
    try:
        with pytest.raises(RuntimeError, match="capability"):
            await app_role_db.assert_tenant_isolation_enforced(strict=True)
    finally:
        await db_session.execute(text(f"REVOKE {role} FROM sanket_app"))
        await db_session.commit()
