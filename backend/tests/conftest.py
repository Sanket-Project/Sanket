"""Shared pytest fixtures.

We spin up a real PostgreSQL via testcontainers, apply the baseline SQL
(extensions + schema + RLS), seed an industries row, and yield a clean
async session + an httpx AsyncClient bound to the FastAPI app.
"""

from __future__ import annotations

import asyncio
import os
import uuid
from pathlib import Path
from typing import AsyncIterator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

SQL_DIR = Path(__file__).resolve().parents[1] / "sql"


@pytest.fixture(scope="session", autouse=True)
def mock_env():
    """Ensure Firebase is disabled for all test runs to prevent test pollution."""
    os.environ["FIREBASE_PROJECT_ID"] = ""
    os.environ["FIREBASE_CREDENTIALS_PATH"] = ""
    os.environ["FIREBASE_WEB_API_KEY"] = ""


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="session")
def postgres_container():
    """Start a real PostgreSQL with pgvector for the test session."""
    from testcontainers.postgres import PostgresContainer

    with PostgresContainer(
        image="pgvector/pgvector:pg16", driver="asyncpg"
    ).with_env("POSTGRES_DB", "prisma_test") as pg:
        os.environ["DATABASE_URL"] = pg.get_connection_url().replace(
            "postgresql+asyncpg://", "postgresql+asyncpg://"
        )
        os.environ["JWT_SECRET"] = "test-secret-min-32-chars-please-rotate-1234"
        yield pg


@pytest_asyncio.fixture(scope="session")
async def setup_schema(postgres_container) -> None:
    """Apply the baseline and phase-specific SQL files exactly once per test session."""
    url = os.environ["DATABASE_URL"]
    engine = create_async_engine(url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as conn:
        for fname in (
            "001_extensions.sql",
            "002_schema.sql",
            "003_rls_policies.sql",
            "005_phase5_realtime_billing.sql",
            "006_phase6_trends_alerts.sql",
        ):
            sql = (SQL_DIR / fname).read_text(encoding="utf-8")
            for stmt in _split_statements(sql):
                if stmt.strip():
                    await conn.exec_driver_sql(stmt)
    await engine.dispose()


def _split_statements(sql: str) -> list[str]:
    """Naive SQL splitter that respects $$-quoted DO blocks."""
    out, buf, in_dollar = [], [], False
    for line in sql.splitlines():
        if "$$" in line:
            in_dollar = not in_dollar if line.count("$$") == 1 else in_dollar
        buf.append(line)
        if not in_dollar and line.rstrip().endswith(";"):
            out.append("\n".join(buf))
            buf = []
    if buf:
        out.append("\n".join(buf))
    return out


@pytest_asyncio.fixture
async def db_session(setup_schema) -> AsyncIterator[AsyncSession]:
    from app.config import get_settings
    from app.core.database import Database

    get_settings.cache_clear()
    db = Database(get_settings())
    async with db._sessionmaker() as session:
        yield session
    await db.close()


@pytest_asyncio.fixture
async def test_tenant_id(db_session: AsyncSession) -> uuid.UUID:
    # Avoid duplicate key value unique violation by checking if tenant already exists
    result = await db_session.execute(
        text("SELECT id FROM tenants WHERE slug = 'test-tenant'")
    )
    row = result.fetchone()
    if row:
        return row[0]

    tenant_id = uuid.uuid4()
    await db_session.execute(
        text(
            """
            INSERT INTO industries (code, display_name, default_horizon_weeks, audit_level)
            VALUES ('fashion', 'Fashion', 26, 'standard'),
                   ('electronics', 'Electronics', 12, 'standard'),
                   ('pharma', 'Pharmaceuticals', 52, 'gxp')
            ON CONFLICT DO NOTHING
            """
        )
    )
    await db_session.execute(
        text(
            """
            INSERT INTO tenants (id, slug, display_name, tier, status,
                                 industries, active_industry)
            VALUES (:id, 'test-tenant', 'Test Tenant', 'enterprise', 'active',
                    ARRAY['fashion','electronics','pharma']::industry_code[],
                    'fashion')
            """
        ),
        {"id": str(tenant_id)},
    )
    await db_session.commit()
    return tenant_id


@pytest_asyncio.fixture
async def client(setup_schema) -> AsyncIterator[AsyncClient]:
    from app.main import create_app

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # Trigger lifespan
        async with app.router.lifespan_context(app):
            yield ac
