from functools import partial
from unittest.mock import AsyncMock

import httpx
import pytest

from app.services.integrations import shopify_client as shop


@pytest.mark.parametrize(
    "host",
    [
        "169.254.169.254",
        "localhost",
        "evil.com",
        "user@store.myshopify.com",
        "store.myshopify.com:443",
        "http://store.myshopify.com",
        "shop.myshopify.com.evil.com",
    ],
)
def test_reject_untrusted_store(host):
    with pytest.raises(shop.ShopifyError):
        shop.normalize_shop_domain(host)


@pytest.fixture
def transport(monkeypatch):
    calls = []
    responses = []

    def respond(request):
        calls.append(request)
        return responses.pop(0)

    monkeypatch.setattr(
        shop, "resolve_connector_host", AsyncMock(return_value="8.8.8.8"), raising=False
    )
    monkeypatch.setattr(
        httpx, "AsyncClient", partial(httpx.AsyncClient, transport=httpx.MockTransport(respond))
    )
    return calls, responses


@pytest.mark.parametrize(
    "link",
    [
        "https://other.myshopify.com/admin/api/products",
        "https://store.myshopify.com/other",
        "http://store.myshopify.com/admin/api/products",
        "https://store.myshopify.com:345/admin/api/x",
        "https://user@store.myshopify.com/admin/api/x",
        "//evil.com/admin/api/x",
    ],
)
async def test_refuse_foreign_cursor(transport, link):
    calls, responses = transport
    responses.extend(
        [
            httpx.Response(200, json={}, headers={"Link": f'<{link}>; rel="next"'}),
            httpx.Response(200, json={}),
        ]
    )
    async with shop.ShopifyClient("store", "test") as client:
        with pytest.raises(shop.ShopifyError):
            _ = [row async for row in client.iter_products()]
    assert len(calls) == 1


@pytest.mark.parametrize("post", [False, True])
async def test_no_redirects_and_pinned_address(transport, post):
    calls, responses = transport
    responses.append(httpx.Response(302, headers={"Location": "https://other.example"}, json={}))
    async with shop.ShopifyClient("store", "test") as client:
        call = client.create_webhook("orders", "https://example.org") if post else client.get_shop()
        with pytest.raises(shop.ShopifyError):
            await call
    assert len(calls) == 1
    assert calls[0].url.host == "8.8.8.8"
    assert calls[0].headers["host"] == "store.myshopify.com"
    assert calls[0].extensions["sni_hostname"] == "store.myshopify.com"


@pytest.mark.parametrize(
    ("header", "delay"), [("99999", 60), ("Wed, 21 Oct 2015 07:28:00 GMT", 0), ("invalid", 2)]
)
async def test_bounded_retry(transport, monkeypatch, header, delay):
    calls, responses = transport
    sleep = AsyncMock()
    monkeypatch.setattr(shop.asyncio, "sleep", sleep)
    responses.extend(
        [httpx.Response(429, headers={"Retry-After": header}), httpx.Response(200, json={})]
    )
    async with shop.ShopifyClient("store", "test") as client:
        await client.get_shop()
    sleep.assert_awaited_once_with(delay)
    assert len(calls) == 2
