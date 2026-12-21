from datetime import UTC, datetime

from board_fixtures import seed_board
from sqlalchemy import select

from app.models.inventory import InventoryLevel
from app.services.warehouse_summary import stock_version, warehouse_summary


async def test_each_warehouse_gets_totals_and_attention_counts(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now, speeds=(30, 20, 10), locations=("Delhi-Saket", "Pune"))
        data = await warehouse_summary(session, tenant_id=tenant, industry="fashion", now=now)
    rows = {row["code"]: row for row in data["warehouses"]}
    assert set(rows) == {"delhi-saket", "pune"}
    assert rows["delhi-saket"]["name"] == "Delhi-Saket"
    assert rows["pune"]["available_units"] == 1500
    assert rows["pune"]["sku_count"] == 3
    assert rows["pune"]["raw_names"] == ["Pune"]
    assert rows["pune"]["needs_stock"] + rows["pune"]["overstocked"] + rows["pune"]["unknown"] <= 3
    assert rows["pune"]["as_of"] is not None


async def test_spellings_merge_and_default_is_left_out(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,), locations=("Delhi",))
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=ids[0], location=" delhi ",
                                   on_hand_units=7, reserved_units=2, inbound_units=1, as_of=now))
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=ids[0], location="default",
                                   on_hand_units=9, reserved_units=0, inbound_units=0, as_of=now))
        await session.flush()
        data = await warehouse_summary(session, tenant_id=tenant, industry="fashion", now=now)
        assert await session.scalar(select(InventoryLevel.id).where(InventoryLevel.location == "default")) is not None
    assert len(data["warehouses"]) == 1
    row = data["warehouses"][0]
    assert row["available_units"] == 505
    assert row["sku_count"] == 1
    assert sorted(row["raw_names"]) == [" delhi ", "Delhi"]


async def test_largest_warehouse_comes_first(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,), locations=("Alpha",))
        session.add(InventoryLevel(tenant_id=tenant, industry="fashion", sku_id=ids[0], location="Zeta",
                                   on_hand_units=9000, reserved_units=0, inbound_units=0, as_of=now))
        await session.flush()
        data = await warehouse_summary(session, tenant_id=tenant, industry="fashion", now=now)
    assert [row["name"] for row in data["warehouses"]] == ["Zeta", "Alpha"]


async def test_route_is_tenant_scoped(client, signed_in_workspace, app_role_db):
    tenant, headers = await signed_in_workspace()
    _, other = await signed_in_workspace()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        await seed_board(session, tenant, now=now)
    response = await client.get("/api/v1/inventory/warehouses", headers=headers)
    assert response.status_code == 200, response.text
    assert len(response.json()["warehouses"]) == 2
    assert (await client.get("/api/v1/inventory/warehouses", headers=other)).json() == {"warehouses": []}


async def test_version_changes_when_stock_changes(app_role_db, make_tenant):
    tenant = await make_tenant()
    now = datetime.now(UTC)
    async with app_role_db.session(str(tenant)) as session:
        ids, _ = await seed_board(session, tenant, now=now, speeds=(5,), locations=("Delhi",))
        before = await stock_version(session, tenant_id=tenant, industry="fashion")
        level = await session.scalar(select(InventoryLevel).where(InventoryLevel.sku_id == ids[0]))
        level.on_hand_units = level.on_hand_units + 1
        await session.flush()
        after_edit = await stock_version(session, tenant_id=tenant, industry="fashion")
        await session.delete(level)
        await session.flush()
        after_delete = await stock_version(session, tenant_id=tenant, industry="fashion")
    assert len({before, after_edit, after_delete}) == 3
