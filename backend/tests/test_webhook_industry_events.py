"""Pharma batch events exist only for pharma workspaces (spec D-D1)."""

from __future__ import annotations

import pytest

from app.models.webhook import events_for_industry

pytestmark = pytest.mark.asyncio


def test_only_pharma_sees_batch_events() -> None:
    assert "pharma_batch.released" in events_for_industry("pharma")
    assert not {e for e in events_for_industry("fashion") if e.startswith("pharma_batch.")}
    assert "forecast.run.completed" in events_for_industry("fashion")


async def test_a_fashion_workspace_cannot_subscribe_to_batch_events(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    r = await client.post(
        "/api/v1/webhooks/endpoints",
        json={"url": "https://hooks.example.com/a", "enabled_events": ["pharma_batch.released"]},
        headers=headers,
    )
    assert r.status_code == 422
    assert "Not available for this workspace" in r.text


async def test_a_pharma_workspace_can(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("pharma")
    r = await client.post(
        "/api/v1/webhooks/endpoints",
        json={"url": "https://hooks.example.com/b", "enabled_events": ["pharma_batch.released"]},
        headers=headers,
    )
    assert r.status_code == 201, r.text


async def test_updating_follows_the_same_rule(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    created = await client.post(
        "/api/v1/webhooks/endpoints",
        json={"url": "https://hooks.example.com/c", "enabled_events": ["forecast.run.completed"]},
        headers=headers,
    )
    r = await client.patch(
        f"/api/v1/webhooks/endpoints/{created.json()['id']}",
        json={"enabled_events": ["pharma_batch.recalled"]},
        headers=headers,
    )
    assert r.status_code == 422
