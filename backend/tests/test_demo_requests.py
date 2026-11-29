"""Lead capture: the landing page's demo form and sign-in's request-access form.

POST /demo-requests and its model existed, but no migration ever created the
table and the path was not public, so every submission failed: 401 for a
visitor, and a missing table behind it. Leads are PII from people with no
workspace, so the app role may insert them and never read them back.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

pytestmark = pytest.mark.asyncio

BACKEND = Path(__file__).resolve().parents[1]


async def test_lead_table_is_insert_only_for_the_app_role(db_session) -> None:
    row = (
        await db_session.execute(
            text(
                "SELECT has_table_privilege('sanket_app', 'demo_requests', 'INSERT'),"
                " has_table_privilege('sanket_app', 'demo_requests', 'SELECT'),"
                " has_table_privilege('sanket_app', 'demo_requests', 'UPDATE'),"
                " has_table_privilege('sanket_app', 'demo_requests', 'DELETE'),"
                " (SELECT relforcerowsecurity FROM pg_class WHERE relname = 'demo_requests')"
            )
        )
    ).one()
    assert tuple(row) == (True, False, False, False, True)


async def test_app_role_can_record_a_lead_but_not_read_one(app_role_db) -> None:
    from app.schemas.demo_request import DemoRequestCreate
    from app.services.leads import insert_demo_request

    body = DemoRequestCreate(
        name="Priya Shah",
        email="priya@leads.example.com",
        company="Atelier Kora",
        industry="fashion",
        source="request_access",
    )
    async with app_role_db.session() as session:
        lead_id = await insert_demo_request(session, body)
    assert lead_id is not None

    with pytest.raises(DBAPIError):
        async with app_role_db.session() as session:
            await session.execute(text("SELECT count(*) FROM demo_requests"))


async def test_lead_table_migration_round_trips(db_session) -> None:
    env = dict(os.environ)
    env["MIGRATION_DATABASE_URL"] = env["DATABASE_URL"]
    try:
        down = subprocess.run(
            [sys.executable, "-m", "alembic", "downgrade", "0043"],
            cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60,
        )
        assert down.returncode == 0, down.stderr
        assert await db_session.scalar(text("SELECT to_regclass('public.demo_requests')")) is None
        await db_session.commit()
    finally:
        up = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60,
        )
        assert up.returncode == 0, up.stderr
    back = await db_session.scalar(text("SELECT to_regclass('public.demo_requests')::text"))
    assert back == "demo_requests"
