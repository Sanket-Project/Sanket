"""The decision queue reports every open decision, most urgent first, whatever the page size."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.asyncio


async def _sku(db, tenant, code):
    pid, sid = uuid.uuid4(), uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category, status) "
             "VALUES (:p, :t, 'fashion', 'Kurti', 'Kurtis', 'active')"),
        {"p": str(pid), "t": str(tenant)},
    )
    await db.execute(
        text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES (:s, :t, :p, 'fashion', :c)"),
        {"s": str(sid), "t": str(tenant), "p": str(pid), "c": code},
    )
    return sid


async def _rec(db, tenant, sku, *, urgency="normal", confidence=50, created_at=None):
    rid = uuid.uuid4()
    await db.execute(
        text(
            "INSERT INTO recommendations (id, tenant_id, industry, sku_id, kind, status, urgency, headline, "
            "recommended_units, confidence, expires_at, created_at) VALUES (:r, :t, 'fashion', :s, "
            "'purchase_order', 'open', :u, 'Order 10 units', 10, :c, :e, :at)"
        ),
        {
            "r": str(rid), "t": str(tenant), "s": str(sku), "u": urgency, "c": confidence,
            "e": datetime.now(UTC) + timedelta(days=1), "at": created_at or datetime.now(UTC),
        },
    )
    return str(rid)


async def test_a_short_page_still_reports_every_open_decision(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    for n in range(25):
        await _rec(db_session, tenant, await _sku(db_session, tenant, f"CNT-{n:02}"))
    await db_session.commit()

    body = (await client.get("/api/v1/decisions?status=open&limit=20", headers=headers)).json()
    assert (body["count"], body["total"], len(body["decisions"])) == (20, 25, 20)
    assert (body["totals"]["purchase_orders"], body["totals"]["units_to_order"]) == (25, 250)


async def test_the_most_urgent_decision_is_on_the_first_page_even_when_older(
    client, signed_in_workspace, db_session
) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    critical = await _rec(
        db_session, tenant, await _sku(db_session, tenant, "URG-OLD"),
        urgency="critical", created_at=datetime.now(UTC) - timedelta(days=2),
    )
    for n in range(5):
        await _rec(db_session, tenant, await _sku(db_session, tenant, f"URG-NEW-{n}"), urgency="normal")
    await db_session.commit()

    body = (await client.get("/api/v1/decisions?status=open&limit=3", headers=headers)).json()
    assert body["decisions"][0]["id"] == critical
    assert body["total"] == 6
