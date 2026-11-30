"""The ₹500 test checkout charged real money for nothing (spec D-D4)."""

from __future__ import annotations

import pytest

from app.config import get_settings

pytestmark = pytest.mark.asyncio


async def test_orders_are_not_offered_in_production(client, signed_in_workspace, monkeypatch) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    settings = get_settings()
    prod_settings = settings.model_copy(update={"app_env": "production"})
    # Override the route's SettingsDep only so dev-login bearer auth stays valid
    # in TenantContextMiddleware while the handler sees is_production=True.
    monkeypatch.setitem(client._transport.app.dependency_overrides, get_settings, lambda: prod_settings)
    for path in ("/api/v1/billing/create-order", "/api/create-order"):
        r = await client.post(path, json={"amount": 50000}, headers=headers)
        assert r.status_code == 404, path
    for path in ("/api/v1/billing/verify-payment", "/api/verify-payment"):
        r = await client.post(
            path,
            json={
                "razorpay_order_id": "order_1",
                "razorpay_payment_id": "pay_1",
                "razorpay_signature": "sig_1",
            },
            headers=headers,
        )
        assert r.status_code == 404, path


@pytest.mark.parametrize("role", ["viewer", "analyst"])
async def test_a_viewer_or_analyst_cannot_create_an_order(client, db_session, make_tenant, role: str) -> None:
    # Reuse the member helper from tests/test_free_trial.py.
    from tests.test_free_trial import _member

    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, role)
    for path in ("/api/v1/billing/create-order", "/api/create-order"):
        r = await client.post(path, json={"amount": 50000}, headers=headers)
        assert r.status_code == 403, f"{role} {path}"
    for path in ("/api/v1/billing/verify-payment", "/api/verify-payment"):
        r = await client.post(
            path,
            json={
                "razorpay_order_id": "order_1",
                "razorpay_payment_id": "pay_1",
                "razorpay_signature": "sig_1",
            },
            headers=headers,
        )
        assert r.status_code == 403, f"{role} {path}"
