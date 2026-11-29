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



LEAD = {
    "name": "Priya Shah",
    "email": "priya@atelier.example.com",
    "company": "Atelier Kora",
    "industry": "fashion",
    "message": "Weekly buys for 25 styles",
}


def _from(ip: str) -> dict[str, str]:
    # trusted_proxy_count is 1, so a single X-Forwarded-For entry is the client
    # address: each test gets its own counter.
    return {"X-Forwarded-For": ip}


async def test_a_visitor_without_an_account_can_request_access(client, db_session) -> None:
    r = await client.post(
        "/api/v1/demo-requests", json={**LEAD, "source": "request_access"}, headers=_from("203.0.113.10")
    )
    assert r.status_code == 201, r.text
    assert r.json() == {"received": True}
    row = (
        await db_session.execute(
            text(
                "SELECT company, industry, source, tier, message FROM demo_requests "
                "WHERE email = 'priya@atelier.example.com'"
            )
        )
    ).one()
    assert tuple(row) == ("Atelier Kora", "fashion", "request_access", None, "Weekly buys for 25 styles")


async def test_the_landing_page_form_keeps_working_unchanged(client, db_session) -> None:
    landing = {
        "name": "Dev Rao",
        "email": "dev@landing.example.com",
        "company": "Rao Mills",
        "industry": "agrocenter",
        "tier": "growth",
        "message": "",
    }
    r = await client.post("/api/v1/demo-requests", json=landing, headers=_from("203.0.113.11"))
    assert r.status_code == 201, r.text
    row = (
        await db_session.execute(
            text("SELECT source, tier, message FROM demo_requests WHERE email = 'dev@landing.example.com'")
        )
    ).one()
    assert tuple(row) == ("landing_demo", "growth", None)


async def test_an_industry_we_do_not_support_is_refused(client) -> None:
    r = await client.post(
        "/api/v1/demo-requests", json={**LEAD, "industry": "aerospace"}, headers=_from("203.0.113.12")
    )
    assert r.status_code == 422


async def test_one_network_can_send_five_requests_in_fifteen_minutes(client) -> None:
    for n in range(5):
        r = await client.post(
            "/api/v1/demo-requests",
            json={**LEAD, "email": f"burst{n}@leads.example.com"},
            headers=_from("203.0.113.13"),
        )
        assert r.status_code == 201, r.text
    sixth = await client.post(
        "/api/v1/demo-requests",
        json={**LEAD, "email": "burst5@leads.example.com"},
        headers=_from("203.0.113.13"),
    )
    assert sixth.status_code == 429
    assert int(sixth.headers["Retry-After"]) > 0
    assert sixth.json()["detail"] == "Too many requests from this network. Try again in a few minutes."


async def test_the_lead_email_never_reaches_the_log(client, monkeypatch) -> None:
    import app.routers.demo_request as module

    lines: list[tuple[str, dict]] = []

    class Recorder:
        def info(self, event: str, **kw) -> None:
            lines.append((event, kw))

        warning = error = info

    monkeypatch.setattr(module, "log", Recorder())
    r = await client.post(
        "/api/v1/demo-requests",
        json={**LEAD, "email": "quiet@leads.example.com"},
        headers=_from("203.0.113.14"),
    )
    assert r.status_code == 201, r.text
    assert [event for event, _ in lines] == ["demo_request.created"]
    assert "quiet@leads.example.com" not in repr(lines)
    assert lines[0][1]["source"] == "landing_demo"
