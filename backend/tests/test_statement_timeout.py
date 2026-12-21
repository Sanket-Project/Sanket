"""A runaway query is cancelled instead of holding a connection forever (remediation 2026-12-15, P2-6).

No statement timeout was set anywhere, so one pathological query could pin a
pooled connection (and its locks) until the pod was killed.
"""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.config import get_settings
from app.core.database import Database

pytestmark = pytest.mark.usefixtures("setup_schema")


def _database(timeout_ms: int) -> Database:
    return Database(get_settings().model_copy(update={"db_statement_timeout_ms": timeout_ms}))


def test_default_timeout_is_two_minutes():
    assert get_settings().db_statement_timeout_ms == 120_000


@pytest.mark.asyncio
@pytest.mark.parametrize("tenant_id", [None, "00000000-0000-0000-0000-000000000001"])
async def test_slow_statement_is_cancelled(tenant_id):
    db = _database(100)
    try:
        with pytest.raises(DBAPIError) as caught:
            async with db.session(tenant_id) as session:
                await session.execute(text("SELECT pg_sleep(1)"))
        assert "statement timeout" in str(caught.value).lower()
    finally:
        await db.close()


@pytest.mark.asyncio
async def test_zero_disables_the_timeout():
    db = _database(0)
    try:
        async with db.session() as session:
            assert (await session.execute(text("SELECT pg_sleep(0.3), 1"))).all()[0][1] == 1
    finally:
        await db.close()


@pytest.mark.asyncio
async def test_timeout_is_local_to_the_transaction():
    db = _database(100)
    try:
        async with db.session() as session:
            await session.execute(text("SET LOCAL statement_timeout = 250"))
            setting = await session.scalar(text("SHOW statement_timeout"))
        assert setting == "250ms"
        async with db._engine.connect() as raw:
            assert await raw.scalar(text("SHOW statement_timeout")) == "100ms"
    finally:
        await db.close()


@pytest.mark.asyncio
async def test_waiting_for_an_advisory_lock_is_not_cancelled():
    """Imports, forecast refreshes and releases queue behind each other on an
    advisory lock. The statement timeout must not turn that queue into 500s;
    it applies again as soon as the lock is held."""
    import asyncio

    from app.core.database import advisory_xact_lock

    db = _database(100)
    holding = asyncio.Event()

    async def holder():
        async with db.session() as session:
            await advisory_xact_lock(session, "test:queue")
            holding.set()
            await asyncio.sleep(0.5)  # longer than the 100 ms timeout

    try:
        task = asyncio.create_task(holder())
        await holding.wait()
        async with db.session() as session:
            await advisory_xact_lock(session, "test:queue")  # waits ~0.5 s
            assert await session.scalar(text("SHOW statement_timeout")) == "100ms"
            with pytest.raises(DBAPIError):
                await session.execute(text("SELECT pg_sleep(1)"))
        await task
    finally:
        await db.close()


def test_every_advisory_lock_wait_goes_through_the_helper():
    import re
    from pathlib import Path

    app = Path(__file__).resolve().parents[1] / "app"
    raw = [
        f"{p.relative_to(app)}"
        for p in app.rglob("*.py")
        if p.name != "database.py"
        and re.search(r"pg_advisory_xact_lock\(", p.read_text(encoding="utf-8"))
    ]
    assert raw == []


# ── Idle-in-transaction timeout ──────────────────────────────────────────────
# A request that opens a transaction and then stalls (a hung await, a lost
# task) held its connection and locks until the pod died.


def test_default_idle_transaction_timeout_is_five_minutes():
    assert get_settings().db_idle_in_transaction_timeout_ms == 300_000


@pytest.mark.asyncio
async def test_stalled_transaction_is_ended():
    import asyncio

    db = Database(
        get_settings().model_copy(
            update={"db_statement_timeout_ms": 0, "db_idle_in_transaction_timeout_ms": 200}
        )
    )

    async def stall() -> None:
        async with db.session() as session:
            setting = await session.scalar(text("SHOW idle_in_transaction_session_timeout"))
            assert setting == "200ms"
            await asyncio.sleep(0.8)  # idle inside the open transaction
            await session.execute(text("SELECT 1"))

    try:
        with pytest.raises(DBAPIError):
            await stall()
    finally:
        await db.close()
