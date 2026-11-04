from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select
from test_buying_sheet_loader import seed as seed_other

from app.models.inventory import InventoryLevel
from app.models.location import Location
from app.models.product import Product, Sku
from app.models.sales import HistoricalSale
from app.scripts.seed_sample_workspace import (
    SLUG,
    WAREHOUSES,
    assert_sample,
    catalogue,
    demo_ready,
    guard_slug,
    seed,
    split_stock,
)

NOW = datetime(2026, 11, 1, tzinfo=UTC)


def test_catalogue_is_fictional_and_complete():
    articles = catalogue()
    assert len(articles) == 48
    assert [sum(a.tier == t for a in articles) for t in ("winning", "moderate", "slow")] == [30, 12, 6]
    codes = [a.code for a in articles]
    assert len(set(codes)) == 48
    ruhani = next(a for a in articles if a.code == "SKU-1042")
    assert ruhani.name == "Ruhani Muslin Thread Embroidery Kurti"
    assert ruhani.colours == ("Black", "White")
    assert ruhani.sizes == ("S", "M", "L", "XL", "XXL")


def test_only_the_sample_slug_is_accepted():
    assert guard_slug(SLUG) == SLUG
    with pytest.raises(SystemExit):
        guard_slug("swecha-client")


async def test_seed_is_repeatable_and_leaves_other_tenants_alone(app_role_db, make_tenant):
    tenant, other = await make_tenant(), await make_tenant()
    async with app_role_db.session(str(other)) as session:
        await seed_other(session, other)
    for _ in range(2):
        async with app_role_db.session(str(tenant)) as session:
            await seed(session, tenant, NOW)
    async with app_role_db.session(str(tenant)) as session:
        assert await session.scalar(select(func.count()).select_from(Product)) == 48
        black_m = await session.scalar(
            select(InventoryLevel.on_hand_units)
            .join(Sku, Sku.id == InventoryLevel.sku_id)
            .where(Sku.sku_code == "SKU-1042-BLACK-M")
        )
        assert black_m == 0
    async with app_role_db.session(str(other)) as session:
        assert await session.scalar(select(func.count()).select_from(Sku)) == 12


def test_only_a_sample_tenant_can_be_rebuilt():
    assert_sample({"sample_data": True})
    with pytest.raises(SystemExit):
        assert_sample({})


@pytest.mark.parametrize(
    ("coverage", "net", "ok"),
    [
        ({"sheet_skus": 420, "forecast_skus": 420}, 149, True),
        ({"sheet_skus": 420, "forecast_skus": 0}, 149, False),
        ({"sheet_skus": 420, "forecast_skus": 420}, None, False),
        ({"sheet_skus": 420, "forecast_skus": 420}, 0, False),
    ],
)
def test_success_needs_full_coverage_and_a_ruhani_order(coverage, net, ok):
    style = {
        "style_code": "SKU-1042",
        "colours": [{"colour": "Black", "cells": {"M": {"to_order": net}}}],
    }
    data = {"state": "ready", "coverage": coverage, "winning": [style]}
    assert demo_ready(data) is ok


@pytest.mark.parametrize("stock", [0, 1, 2, 9, 14, 100])
def test_split_stock_adds_back_up(stock):
    parts = split_stock(stock)
    assert len(parts) == len(WAREHOUSES)
    assert sum(parts) == stock
    assert min(parts) >= 0


async def test_seed_spreads_stock_and_sales_across_warehouses(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant, NOW)
        places = set((await session.execute(select(InventoryLevel.location))).scalars().all())
        sold_at = set((await session.execute(select(HistoricalSale.location).distinct())).scalars().all())
        ruhani_s = (await session.execute(
            select(func.sum(InventoryLevel.on_hand_units)).join(Sku, Sku.id == InventoryLevel.sku_id)
            .where(Sku.sku_code == "SKU-1042-BLACK-S")
        )).scalar_one()
        registered = set((await session.execute(select(Location.name))).scalars().all())
    names = {name for name, _ in WAREHOUSES}
    assert places == names
    assert sold_at == names
    assert ruhani_s == 14  # The demo's fixed stock figure stays the same in total.
    assert registered == names
