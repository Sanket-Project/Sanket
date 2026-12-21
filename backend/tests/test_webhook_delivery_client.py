"""One delivery client for every webhook send (15 Dec remediation, deferred minor).

The manual retry built its own httpx client that honoured HTTP(S)_PROXY, unlike
the worker's. And deliveries connect to the pinned IP, so a pooled connection
could carry one hostname's TLS session to another hostname on the same CDN IP
(421 Misdirected Request). Every send now uses delivery_client(): no proxy
from the environment, no kept-alive connections.
"""

import inspect
import re

from app.routers import webhooks as webhook_routes
from app.services import webhooks


async def test_delivery_client_ignores_proxy_env_and_reuses_no_connection():
    async with webhooks.delivery_client() as client:
        assert client.trust_env is False
        assert client._transport._pool._max_keepalive_connections == 0


def test_every_webhook_send_uses_the_delivery_client():
    for module in (webhooks, webhook_routes):
        source = inspect.getsource(module)
        built = re.findall(r"httpx\.AsyncClient\(", source)
        allowed = 1 if module is webhooks else 0  # the one inside delivery_client
        assert len(built) == allowed, f"{module.__name__} builds its own httpx client"
