"""Outbound webhook destinations must be public (production remediation 2026-12-15, P2-2).

A workspace admin could point a webhook at localhost, the private network or a
cloud metadata address, and read the reply back from the delivery log. The
address is now checked when the endpoint is saved and again, after DNS, at
every delivery, which then connects to the checked IP and nothing else.
"""

# ruff: noqa: S106
from __future__ import annotations

import socket
import uuid

import httpx
import pytest
from sqlalchemy import text

from app.models.webhook import WebhookDelivery, WebhookEndpoint, WebhookEventType
from app.services import webhooks

ENDPOINTS = "/api/v1/webhooks/endpoints"
PUBLIC_IP = "93.184.216.34"


@pytest.fixture
def dns(monkeypatch):
    """Answer chosen hostnames; everything else (the test database) resolves normally."""
    answers: dict[str, list[str]] = {}
    real = socket.getaddrinfo

    def fake(host, port, *args, **kwargs):
        if host in answers:
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in answers[host]]
        return real(host, port, *args, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", fake)
    return answers


@pytest.fixture(autouse=True)
async def _clean(db_session):
    await db_session.execute(text("DELETE FROM webhook_deliveries"))
    await db_session.execute(text("DELETE FROM webhook_endpoints"))
    await db_session.commit()


def _body(url: str) -> dict:
    return {"url": url, "enabled_events": [WebhookEventType.forecast_run_completed.value]}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "url",
    [
        "https://127.0.0.1/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.5/hook",
        "https://[::1]/hook",
    ],
)
async def test_private_destinations_are_refused_on_save(client, signed_in_workspace, url):
    _, headers = await signed_in_workspace()

    r = await client.post(ENDPOINTS, headers=headers, json=_body(url))

    assert r.status_code == 422, r.text
    assert "public" in r.json()["detail"].lower()


@pytest.mark.asyncio
async def test_mixed_dns_answer_refused(client, signed_in_workspace, dns):
    dns["mixed.example.test"] = [PUBLIC_IP, "10.0.0.9"]
    _, headers = await signed_in_workspace()

    r = await client.post(ENDPOINTS, headers=headers, json=_body("https://mixed.example.test/h"))

    assert r.status_code == 422, r.text


@pytest.mark.asyncio
async def test_public_destination_is_accepted(client, signed_in_workspace, dns):
    dns["hooks.example.test"] = [PUBLIC_IP]
    _, headers = await signed_in_workspace()

    r = await client.post(ENDPOINTS, headers=headers, json=_body("https://hooks.example.test/h"))

    assert r.status_code == 201, r.text


async def _delivery(db_session, tenant_id, url: str) -> int:
    endpoint = WebhookEndpoint(
        id=uuid.uuid4(),
        tenant_id=tenant_id,
        url=url,
        secret="whsec_destination_test",
        enabled_events=[WebhookEventType.forecast_run_completed.value],
        is_active=True,
    )
    db_session.add(endpoint)
    await db_session.flush()
    delivery = WebhookDelivery(
        tenant_id=tenant_id,
        endpoint_id=endpoint.id,
        event_id=uuid.uuid4(),
        event_type=WebhookEventType.forecast_run_completed,
        payload={"ok": True},
        status="pending",
        attempt_count=0,
    )
    db_session.add(delivery)
    await db_session.commit()
    return delivery.id


@pytest.mark.asyncio
async def test_delivery_refuses_a_name_that_now_resolves_private(db_session, test_tenant_id, dns):
    dns["rebound.example.test"] = ["10.0.0.7"]
    delivery_id = await _delivery(db_session, test_tenant_id, "https://rebound.example.test/h")
    sent: list[httpx.Request] = []

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: sent.append(r) or httpx.Response(200))
    ) as http:
        await webhooks._try_deliver(db_session, delivery_id, http)
    await db_session.commit()

    delivery = await db_session.get(WebhookDelivery, delivery_id)
    await db_session.refresh(delivery)
    assert sent == []
    assert delivery.status == "pending"  # retried later, in case DNS was wrong
    assert delivery.next_retry_at is not None
    assert "not allowed" in (delivery.response_body or "").lower()


@pytest.mark.asyncio
async def test_delivery_connects_to_the_checked_address(db_session, test_tenant_id, dns):
    dns["hooks.example.test"] = [PUBLIC_IP]
    delivery_id = await _delivery(db_session, test_tenant_id, "https://hooks.example.test/h")
    sent: list[httpx.Request] = []

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: sent.append(r) or httpx.Response(200))
    ) as http:
        await webhooks._try_deliver(db_session, delivery_id, http)
    await db_session.commit()

    assert len(sent) == 1
    assert sent[0].url.host == PUBLIC_IP
    assert sent[0].headers["host"] == "hooks.example.test"
    assert sent[0].extensions["sni_hostname"] == "hooks.example.test"
