"""WooCommerce orders count as demand only once paid and not undone (audit 2026-11-16, B9).

WooCommerce's REST API returns every status by default. Pending (unpaid),
failed, cancelled, fully refunded and draft orders are not demand.
"""
from __future__ import annotations

import uuid

import pytest

from app.services.integrations.woocommerce_sync import order_to_sale_rows

SKU = uuid.uuid4()


def order(status: str) -> dict:
    return {"id": 9, "number": "9", "status": status, "date_created_gmt": "2026-03-02T10:00:00",
            "line_items": [{"product_id": 77, "variation_id": 0, "quantity": 3, "total": "300.00"}]}


@pytest.mark.parametrize("status", ["processing", "completed", "on-hold"])
def test_paid_orders_are_demand(status):
    assert [r["units_sold"] for r in order_to_sale_rows(order(status), {"77": SKU}, "fashion")] == [3]


@pytest.mark.parametrize("status", ["pending", "failed", "cancelled", "refunded", "checkout-draft", "trash"])
def test_unpaid_or_undone_orders_are_not_demand(status):
    assert order_to_sale_rows(order(status), {"77": SKU}, "fashion") == []
