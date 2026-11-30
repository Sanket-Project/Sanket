"""Billing meters: live gauges, counted events, and an honest 'not measured' (spec D-D3)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.asyncio


async def test_seats_and_skus_are_counted_live(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    pid = uuid.uuid4()
    await db_session.execute(
        text(
            "INSERT INTO products (id, tenant_id, industry, name, category) "
            "VALUES (:p, :t, 'fashion', 'Kurta', 'Kurtas')"
        ),
        {"p": pid, "t": tenant},
    )
    for n in range(3):
        await db_session.execute(
            text(
                "INSERT INTO skus (id, tenant_id, product_id, industry, sku_code, is_active) "
                "VALUES (:s, :t, :p, 'fashion', :c, :a)"
            ),
            {"s": uuid.uuid4(), "t": tenant, "p": pid, "c": f"K-{n}", "a": n < 2},
        )
    await db_session.commit()

    meters = (await client.get("/api/v1/billing/usage", headers=headers)).json()["meters"]
    assert (meters["active_sku"]["used"], meters["active_sku"]["measured"]) == (2, True)
    assert (meters["user_seat"]["used"], meters["user_seat"]["measured"]) == (1, True)
    for meter in ("forecast_row", "training_minute", "signal_ingest"):
        assert meters[meter] == {
            "used": None,
            "limit": meters[meter]["limit"],
            "pct": 0.0,
            "measured": False,
        }
    assert meters["api_request"]["measured"] is True
