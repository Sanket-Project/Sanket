"""Support sessions: opened with a reason, time-boxed, in both audit logs (spec §6.2)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import text

from app.core.platform_authz import SupportGrant, require_support_session
from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)

REASON = "Customer asked us to check their failing Shopify sync"

probe = APIRouter()


@probe.get("/probe/{tenant_id}")
async def _probe(grant: Annotated[SupportGrant, Depends(require_support_session)]) -> dict:
    return {"session_id": str(grant.session_id), "expires_at": grant.expires_at.isoformat()}


def _mount(client) -> None:
    client._transport.app.include_router(probe)


async def _open(client, headers, tenant_id, **body):
    return await client.post(
        f"/api/v1/admin/tenants/{tenant_id}/support-sessions",
        headers=headers,
        json={"reason": REASON, **body},
    )


async def _logged(db_session, table: str, action: str, tenant_id) -> list:
    column = "tenant_id"
    return (
        (
            await db_session.execute(
                text(f"SELECT * FROM {table} WHERE action = :a AND {column} = :t"),  # noqa: S608
                {"a": action, "t": tenant_id},
            )
        )
        .mappings()
        .all()
    )


async def test_open_writes_both_logs(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    operator_id, headers = await platform_operator_headers()
    customer = await seed_customer()
    response = await _open(platform_client, headers, customer.tenant_id, duration_minutes=30)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["tenant_id"] == str(customer.tenant_id)
    assert body["reason"] == REASON
    assert body["expires_at"]

    [platform_row] = await _logged(
        db_session, "platform_audit_events", "platform.support_session.open", customer.tenant_id
    )
    assert platform_row["actor_user_id"] == operator_id
    assert platform_row["target_id"] == body["session_id"]
    assert platform_row["detail"]["reason"] == REASON
    assert platform_row["detail"]["duration_minutes"] == 30
    [customer_row] = await _logged(
        db_session, "audit_log", "platform.support_session.open", customer.tenant_id
    )
    assert customer_row["user_id"] == operator_id
    assert customer_row["entity_id"] == body["session_id"]


async def test_reason_and_duration_rules(platform_client, platform_operator_headers, seed_customer):
    _, headers = await platform_operator_headers("support")
    customer = await seed_customer()
    short = await platform_client.post(
        f"/api/v1/admin/tenants/{customer.tenant_id}/support-sessions",
        headers=headers,
        json={"reason": "too short"},
    )
    assert short.status_code == 422
    too_long = await _open(platform_client, headers, customer.tenant_id, duration_minutes=121)
    assert too_long.status_code == 422
    assert too_long.json() == {"detail": "Support sessions last at most 120 minutes"}
    zero = await _open(platform_client, headers, customer.tenant_id, duration_minutes=0)
    assert zero.status_code == 422
    ok = await _open(platform_client, headers, customer.tenant_id)
    assert ok.status_code == 201, ok.text


async def test_unknown_or_operator_tenant_is_404(
    platform_client, platform_operator_headers, operator_tenant
):
    _, headers = await platform_operator_headers()
    response = await _open(platform_client, headers, operator_tenant)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


async def test_gate_requires_your_own_live_session(
    platform_client, platform_operator_headers, seed_customer
):
    _mount(platform_client)
    _, headers = await platform_operator_headers()
    _, other_headers = await platform_operator_headers()
    a = await seed_customer()
    b = await seed_customer()

    refused = await platform_client.get(f"/probe/{a.tenant_id}", headers=headers)
    assert refused.status_code == 403
    assert refused.json()["code"] == "support_session_required"

    opened = await _open(platform_client, headers, a.tenant_id)
    allowed = await platform_client.get(f"/probe/{a.tenant_id}", headers=headers)
    assert allowed.status_code == 200
    assert allowed.json()["session_id"] == opened.json()["session_id"]

    someone_else = await platform_client.get(f"/probe/{a.tenant_id}", headers=other_headers)
    assert someone_else.status_code == 403
    other_tenant = await platform_client.get(f"/probe/{b.tenant_id}", headers=headers)
    assert other_tenant.status_code == 403


async def test_expired_session_is_refused(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    _mount(platform_client)
    operator_id, headers = await platform_operator_headers()
    customer = await seed_customer()
    await db_session.execute(
        text(
            "INSERT INTO support_access_sessions (tenant_id, admin_user_id, reason, created_at, "
            "expires_at) VALUES (:t, :a, :r, now() - interval '2 hours', now() - interval '1 hour')"
        ),
        {"t": customer.tenant_id, "a": operator_id, "r": REASON},
    )
    await db_session.commit()
    response = await platform_client.get(f"/probe/{customer.tenant_id}", headers=headers)
    assert response.status_code == 403
    active = await platform_client.get(
        f"/api/v1/admin/tenants/{customer.tenant_id}/support-sessions/active", headers=headers
    )
    assert active.json() == {"session": None}


async def test_end_writes_both_logs_and_closes_the_gate(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    _mount(platform_client)
    operator_id, headers = await platform_operator_headers()
    customer = await seed_customer()
    session_id = (await _open(platform_client, headers, customer.tenant_id)).json()["session_id"]
    active = await platform_client.get(
        f"/api/v1/admin/tenants/{customer.tenant_id}/support-sessions/active", headers=headers
    )
    assert active.json()["session"]["session_id"] == session_id

    ended = await platform_client.post(
        f"/api/v1/admin/support-sessions/{session_id}/end", headers=headers
    )
    assert ended.status_code == 200, ended.text
    assert ended.json()["session_id"] == session_id
    assert ended.json()["tenant_id"] == str(customer.tenant_id)
    assert ended.json()["ended_at"]

    [platform_row] = await _logged(
        db_session, "platform_audit_events", "platform.support_session.end", customer.tenant_id
    )
    assert platform_row["actor_user_id"] == operator_id
    assert platform_row["target_id"] == session_id
    [customer_row] = await _logged(
        db_session, "audit_log", "platform.support_session.end", customer.tenant_id
    )
    assert customer_row["entity_id"] == session_id

    gate = await platform_client.get(f"/probe/{customer.tenant_id}", headers=headers)
    assert gate.status_code == 403
    again = await platform_client.post(
        f"/api/v1/admin/support-sessions/{session_id}/end", headers=headers
    )
    assert again.status_code == 404
    assert again.json() == {"detail": "Not Found"}


async def test_only_owner_or_super_admin_can_end(
    platform_client, platform_operator_headers, seed_customer
):
    _, owner = await platform_operator_headers()
    _, other_admin = await platform_operator_headers("admin")
    _, super_admin = await platform_operator_headers("super_admin")
    customer = await seed_customer()
    session_id = (await _open(platform_client, owner, customer.tenant_id)).json()["session_id"]

    url = f"/api/v1/admin/support-sessions/{session_id}/end"
    assert (await platform_client.post(url, headers=other_admin)).status_code == 404
    assert (await platform_client.post(url, headers=super_admin)).status_code == 200


async def test_detail_shows_the_active_session(
    platform_client, platform_operator_headers, seed_customer
):
    _, headers = await platform_operator_headers()
    _, other_headers = await platform_operator_headers()
    customer = await seed_customer()
    session_id = (await _open(platform_client, headers, customer.tenant_id)).json()["session_id"]

    mine = await platform_client.get(f"/api/v1/admin/tenants/{customer.tenant_id}", headers=headers)
    assert mine.json()["support_session"]["session_id"] == session_id
    assert mine.json()["support_session"]["reason"] == REASON
    theirs = await platform_client.get(
        f"/api/v1/admin/tenants/{customer.tenant_id}", headers=other_headers
    )
    assert theirs.json()["support_session"] is None
