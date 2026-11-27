"""Connector destinations are tenant input and never authority to reach private services."""
from __future__ import annotations

import socket
import ssl
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from sqlalchemy.engine import make_url

from app.services.integrations import sql_source
from app.services.integrations.network_safety import ConnectorTLSContext
from app.services.integrations.woocommerce_client import WooCommerceClient, WooCommerceError


@pytest.mark.parametrize("host", ["127.0.0.1", "169.254.169.254", "10.0.0.1", "::1", "::ffff:127.0.0.1", "0.0.0.0"])
async def test_sql_rejects_unsafe_address_before_opening_engine(monkeypatch, host):
    create = Mock(side_effect=AssertionError("unsafe engine constructed"))
    monkeypatch.setattr(sql_source, "create_async_engine", create)
    authority = f"[{host}]" if ":" in host else host
    with pytest.raises(sql_source.SqlSourceError, match="destination"):
        await sql_source._open("postgres", f"postgresql://u:p@{authority}/db")
    create.assert_not_called()


@pytest.mark.parametrize("query", ["host=127.0.0.1", "hostaddr=127.0.0.1", "unix_socket=/tmp/mysql.sock", "service=internal", "passfile=/etc/passwd"])
def test_sql_rejects_driver_options_that_override_destination(query):
    with pytest.raises(sql_source.SqlSourceError, match="options"):
        sql_source.normalize_dsn("postgres", f"postgresql://u:p@db.example/db?{query}")


async def test_sql_dns_mixed_public_and_private_is_rejected(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 5432)),
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 5432)),
    ])
    create = Mock()
    monkeypatch.setattr(sql_source, "create_async_engine", create)
    with pytest.raises(sql_source.SqlSourceError, match="destination"):
        await sql_source._open("postgres", "postgresql://u:p@db.example/db")
    create.assert_not_called()


async def test_sql_pins_public_dns_result_and_requires_verified_tls(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 5432)),
    ])
    create = Mock()
    monkeypatch.setattr(sql_source, "create_async_engine", create)
    await sql_source._open("postgres", "postgresql://u:p@db.example/db")
    args, kwargs = create.call_args
    assert make_url(args[0]).host == "8.8.8.8"
    context = kwargs["connect_args"]["ssl"]
    assert context.check_hostname
    assert context.hostname == "db.example"


async def test_sql_driver_error_never_echoes_credentials(monkeypatch):
    engine = Mock()
    engine.connect.side_effect = RuntimeError("password=operator-secret host=internal.private")
    engine.dispose = AsyncMock()
    monkeypatch.setattr(sql_source, "_open", AsyncMock(return_value=engine))
    with pytest.raises(sql_source.SqlSourceError) as exc:
        await sql_source.validate_connection("postgres", "postgresql://u:p@db.example/db")
    assert "operator-secret" not in str(exc.value)
    assert "internal.private" not in str(exc.value)
    engine.dispose.assert_awaited_once()


@pytest.mark.parametrize("host", ["127.0.0.1", "169.254.169.254", "[::1]", "[::ffff:127.0.0.1]"])
async def test_woo_private_ip_never_reaches_http_transport(host):
    calls = []
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: calls.append(r) or httpx.Response(200))) as http:
        with pytest.raises(WooCommerceError, match="destination"):
            async with WooCommerceClient(f"https://{host}", "key", "secret", http_client=http) as client:
                await client.validate_credentials()
    assert not calls


async def test_woo_pins_dns_preserves_host_and_sni_and_refuses_redirect(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
    ])
    calls = []
    def handle(request):
        calls.append(request)
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle), follow_redirects=True) as http:
        with pytest.raises(WooCommerceError, match="redirect"):
            async with WooCommerceClient("https://store.example", "key", "secret", http_client=http) as client:
                await client.validate_credentials()
    assert len(calls) == 1
    assert calls[0].url.host == "8.8.8.8"
    assert calls[0].headers["host"] == "store.example"
    assert calls[0].extensions["sni_hostname"] == "store.example"


@pytest.mark.parametrize("url", ["https://u:p@example.com", "https://example.com?host=evil", "https://example.com/#fragment"])
def test_woo_rejects_credentials_query_and_fragment_in_base_url(url):
    with pytest.raises(WooCommerceError):
        WooCommerceClient(url, "key", "secret")


def test_database_tls_checks_original_hostname_after_ip_pinning():
    context = ConnectorTLSContext("db.example")
    tls = context.wrap_bio(ssl.MemoryBIO(), ssl.MemoryBIO(), server_hostname="8.8.8.8")
    assert tls.server_hostname == "db.example"
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname


def test_woo_never_sends_credentials_over_plain_http():
    with pytest.raises(WooCommerceError, match="HTTPS"):
        WooCommerceClient("http://store.example", "key", "secret")


async def test_sql_products_are_registered_before_fact_feeds(monkeypatch):
    import uuid

    from app.models.enums import IndustryCode
    calls = []
    async def fetch(provider, dsn, query):
        calls.append(query)
        return [], []
    monkeypatch.setattr(sql_source, "fetch_rows", fetch)
    await sql_source.run_sql_sync(
        db=None, tenant_id=uuid.uuid4(), provider="postgres", industry=IndustryCode.fashion,
        dsn="postgresql://fixture/db", queries={"products_query": "products", "sales_query": "sales", "inventory_query": "inventory"},
    )
    assert calls[0] == "products"
