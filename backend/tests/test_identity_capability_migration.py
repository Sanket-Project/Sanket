"""Upgrade/rollback must work with capability roles shared by multiple DBs."""
import asyncio
import os
import subprocess
import sys
import uuid
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine


async def test_capability_migration_roundtrip_does_not_drop_shared_roles(setup_schema):
    base = make_url(os.environ["DATABASE_URL"])
    dbname = f"capability_probe_{uuid.uuid4().hex[:12]}"
    admin = create_async_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        await conn.execute(text(f'CREATE DATABASE "{dbname}"'))
    url = base.set(database=dbname).render_as_string(hide_password=False)
    env = {**os.environ, "DATABASE_URL": url, "MIGRATION_DATABASE_URL": url}
    try:
        for direction, revision in (("upgrade", "head"), ("downgrade", "0039"), ("upgrade", "head")):
            result = await asyncio.to_thread(
                subprocess.run, [sys.executable, "-m", "alembic", direction, revision],
                cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True, text=True,
            )
            # Migration diagnostics never echo the credentials in either URL.
            assert result.returncode == 0, result.stderr.replace(url, "<test database>")
    finally:
        async with admin.connect() as conn:
            await conn.execute(text(f'DROP DATABASE "{dbname}" WITH (FORCE)'))
        await admin.dispose()
