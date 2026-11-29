"""The Inventory filter, its counts and the rows' labels follow one rule."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

import app.services.inventory_overview as overview_module
from app.services.inventory_overview import inventory_overview
from app.services.stock_attention import location_attention

pytestmark = pytest.mark.asyncio


def test_the_rule_matches_the_inventory_page() -> None:
    assert location_attention({"status": "critical", "cover_days": 3}) == "critical"
    assert location_attention({"status": "low", "cover_days": None}) == "unknown"
    assert location_attention({"status": None, "cover_days": 10}) == "unknown"
    assert location_attention(
        {"status": "healthy", "cover_days": None, "location_demand": {"weekly_units": 0}}
    ) == "healthy"


async def _stock(db, tenant, code, locations):
    pid, sid = uuid.uuid4(), uuid.uuid4()
    await db.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category) VALUES (:p,:t,'fashion','Kurta','Kurtas')"),
        {"p": pid, "t": tenant},
    )
    await db.execute(
        text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code) VALUES (:s,:t,:p,'fashion',:c)"),
        {"s": sid, "t": tenant, "p": pid, "c": code},
    )
    for loc in locations:
        await db.execute(
            text(
                "INSERT INTO inventory_levels (tenant_id,sku_id,industry,location,on_hand_units,reserved_units,inbound_units) "
                "VALUES (:t,:s,'fashion',:l,10,0,0)"
            ),
            {"t": tenant, "s": sid, "l": loc},
        )
    return str(sid)


async def test_needs_stock_only_counts_the_chosen_location(db_session, app_role_db, make_tenant, monkeypatch) -> None:
    tenant = await make_tenant()
    a = await _stock(db_session, tenant, "KURTA-A", ["Hyderabad", "Warangal"])
    b = await _stock(db_session, tenant, "KURTA-B", ["Hyderabad", "Warangal"])
    await db_session.commit()
    statuses = {
        a: {"Hyderabad": ("critical", 3), "Warangal": ("healthy", 40)},
        b: {"Hyderabad": ("healthy", 40), "Warangal": ("low", 9)},
    }

    async def fake_coverage(session, *, tenant_id, industry, sku_ids=None):
        wanted = {str(s) for s in sku_ids} if sku_ids is not None else set(statuses)
        return {"skus": [
            {"sku_id": sid, "locations": [
                {"location": loc, "status": status, "cover_days": days, "location_demand": {"weekly_units": 5}}
                for loc, (status, days) in locs.items()
            ]}
            for sid, locs in statuses.items() if sid in wanted
        ]}

    monkeypatch.setattr(overview_module, "coverage", fake_coverage)
    async with app_role_db.session(str(tenant)) as session:
        everywhere = await inventory_overview(session, tenant_id=tenant, industry="fashion", attention="needs")
        hyderabad = await inventory_overview(
            session, tenant_id=tenant, industry="fashion", location="Hyderabad", attention="needs"
        )

    assert {s["sku_code"] for s in everywhere["skus"]} == {"KURTA-A", "KURTA-B"}
    assert everywhere["attention_counts"] == {"needs": 2, "excess": 0, "unknown": 0}
    assert [s["sku_code"] for s in hyderabad["skus"]] == ["KURTA-A"]
    assert hyderabad["attention_counts"]["needs"] == 1
