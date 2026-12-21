"""Report-mode probes: why tenant isolation or the scheduler role is unsafe (§9.1, §10.6)."""

from __future__ import annotations

import os

from app.config import get_settings
from app.core.database import Database


def _database(**overrides) -> Database:
    get_settings.cache_clear()
    return Database(get_settings().model_copy(update=overrides))


async def test_app_role_has_no_isolation_problems(app_role_db):
    assert await app_role_db.tenant_isolation_problems() == []


async def test_superuser_is_reported(setup_schema):
    db = _database(database_url=os.environ["DATABASE_URL"])
    try:
        assert "the database role is a superuser" in await db.tenant_isolation_problems()
    finally:
        await db.close()


async def test_unreachable_database_is_reported(setup_schema):
    db = _database(database_url="postgresql+asyncpg://nobody:nothing@127.0.0.1:1/none")
    try:
        problems = await db.tenant_isolation_problems()
    finally:
        await db.close()
    assert len(problems) == 1
    assert problems[0].startswith("could not check: ")


async def test_scheduler_unset_is_reported(app_role_db):
    assert await app_role_db.scheduler_role_problems() == [
        "SCHEDULER_DATABASE_URL is not configured"
    ]


async def test_unsafe_scheduler_is_reported(app_role_db):
    db = Database(
        app_role_db._settings.model_copy(
            update={"scheduler_database_url": os.environ["DATABASE_URL"]}
        )
    )
    try:
        problems = await db.scheduler_role_problems()
    finally:
        await db.close()
    assert "the scheduler role is a superuser" in problems
