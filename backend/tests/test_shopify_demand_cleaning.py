"""Shopify orders must count real demand only (audit 2026-11-16, Phase 2 item 5).

Cancelled and test orders, gift cards and refunded units are not demand, and
discounts are not revenue. An order that becomes cancelled after its sales were
stored must remove them. Payload shapes follow Shopify's Admin REST order.
"""
from __future__ import annotations

import uuid
from contextlib import asynccontextmanager

import pytest

from app.services.integrations import shopify_sync
from app.services.integrations.shopify_sync import order_to_sale_rows

SKU = uuid.uuid4()
VARIANTS = {"9001": SKU}


def order(**extra) -> dict:
    base = {
        "id": 501,
        "created_at": "2026-03-02T10:00:00+05:30",
        "cancelled_at": None,
        "test": False,
        "line_items": [{"id": 11, "variant_id": 9001, "quantity": 4, "price": "100.00"}],
        "refunds": [],
    }
    return {**base, **extra}


def test_a_cancelled_order_is_not_demand():
    assert order_to_sale_rows(order(cancelled_at="2026-03-03T09:00:00+05:30"), VARIANTS, "fashion") == []


def test_a_test_order_is_not_demand():
    assert order_to_sale_rows(order(test=True), VARIANTS, "fashion") == []


def test_gift_card_lines_are_skipped():
    gift = {"id": 12, "variant_id": 9001, "quantity": 1, "price": "500.00", "gift_card": True}
    rows = order_to_sale_rows(order(line_items=[order()["line_items"][0], gift]), VARIANTS, "fashion")
    assert [r["units_sold"] for r in rows] == [4]


def test_refunded_units_are_subtracted_and_a_fully_refunded_line_is_dropped():
    lines = [order()["line_items"][0], {"id": 13, "variant_id": 9001, "quantity": 2, "price": "50.00"}]
    refunds = [{"refund_line_items": [{"line_item_id": 11, "quantity": 1}, {"line_item_id": 13, "quantity": 2}]},
               {"refund_line_items": [{"line_item_id": 11, "quantity": 1}]}]
    rows = order_to_sale_rows(order(line_items=lines, refunds=refunds), VARIANTS, "fashion")
    assert [(r["metadata_"]["line_item_id"], r["units_sold"]) for r in rows] == [(11, 2)]
    assert rows[0]["gross_revenue"] == 200.0


def test_discounts_reduce_net_revenue_not_gross():
    line = {**order()["line_items"][0], "discount_allocations": [{"amount": "30.00"}, {"amount": "10.00"}]}
    rows = order_to_sale_rows(order(line_items=[line]), VARIANTS, "fashion")
    assert rows[0]["gross_revenue"] == 400.0
    assert rows[0]["net_revenue"] == 360.0


def test_a_partly_refunded_discounted_line_keeps_the_discount_share():
    line = {**order()["line_items"][0], "total_discount": "40.00"}
    rows = order_to_sale_rows(order(line_items=[line], refunds=[{"refund_line_items": [
        {"line_item_id": 11, "quantity": 2}]}]), VARIANTS, "fashion")
    assert rows[0]["units_sold"] == 2
    assert rows[0]["gross_revenue"] == 200.0
    assert rows[0]["net_revenue"] == 180.0


class _FakeDb:
    @asynccontextmanager
    async def session(self, tenant_id):
        yield object()


class _Conn:
    target_industry = "fashion"


@pytest.mark.asyncio
async def test_a_webhook_for_a_now_cancelled_order_removes_its_stored_sales(monkeypatch):
    replaced: list[tuple] = []

    async def fake_map(session, tenant_id):
        return VARIANTS

    async def fake_replace(session, tenant_id, order_id, rows):
        replaced.append((order_id, rows))

    monkeypatch.setattr(shopify_sync, "_load_variant_sku_map", fake_map)
    monkeypatch.setattr(shopify_sync, "_replace_order_sales", fake_replace)

    summary = await shopify_sync.ingest_single_order(
        db=_FakeDb(), tenant_id=uuid.uuid4(), connection=_Conn(),
        order_payload=order(cancelled_at="2026-03-03T09:00:00+05:30"))

    assert replaced == [(501, [])]
    assert summary["units"] == 0


class _Session:
    async def execute(self, *args, **kwargs):
        return None


class _SessionDb:
    @asynccontextmanager
    async def session(self, tenant_id):
        yield _Session()


class _PollConn:
    target_industry = "fashion"
    access_token_encrypted = "x"
    state = {"orders_cursor": "2026-03-01T00:00:00+05:30"}
    provider = "shopify"
    shop_domain = "demo.myshopify.com"


class _Client:
    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def iter_orders(self, created_at_min=None):
        yield order(cancelled_at="2026-03-03T09:00:00+05:30")


@pytest.mark.asyncio
async def test_the_poller_removes_sales_of_an_order_that_is_now_cancelled(monkeypatch):
    replaced: list[tuple] = []

    async def fake_map(session, tenant_id):
        return VARIANTS

    async def fake_replace(session, tenant_id, order_id, rows):
        replaced.append((order_id, rows))

    monkeypatch.setattr(shopify_sync, "_load_variant_sku_map", fake_map)
    monkeypatch.setattr(shopify_sync, "_replace_order_sales", fake_replace)
    monkeypatch.setattr(shopify_sync, "decrypt_secret", lambda value: "token")
    monkeypatch.setattr(shopify_sync, "ShopifyClient", _Client)

    summary = await shopify_sync.ingest_orders_incremental(db=_SessionDb(), tenant_id=uuid.uuid4(), connection=_PollConn())

    assert replaced == [(501, [])]
    assert summary["units"] == 0
