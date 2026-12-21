"""No console response carries a secret, and none shows customer contents without a session."""

from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy import text

from tests.platform_fixtures import (  # noqa: F401
    make_operator,
    operator_headers,
    operator_tenant,
    platform_client,
    platform_operator_headers,
    seed_customer,
)
from tests.test_admin_route_guard import admin_routes

FORBIDDEN_KEYS = {
    "password_hash",
    "mfa_secret",
    "firebase_uid",
    "state",
    "access_token_encrypted",
    "token_hash",
}
PASSWORD_HASH = "$argon2id$v=19$m=65536,t=3,p=4$CANARY-PASSWORD-HASH"
CONTENTS = ("CANARY-SKU-NAME", "CANARY-ERROR-TEXT")


async def _seed(seed_customer, db_session):
    customer = await seed_customer(
        skus=1, integration_status="error", pending_invite=True, signals=1, sales_weeks=1
    )
    await db_session.execute(
        text("UPDATE users SET password_hash = :h WHERE id = :u"),
        {"h": PASSWORD_HASH, "u": customer.owner_user_id},
    )
    await db_session.commit()
    invite_hash = await db_session.scalar(
        text("SELECT token_hash FROM invites WHERE tenant_id = :t"), {"t": customer.tenant_id}
    )
    assert invite_hash
    return customer, invite_hash


def _requests(customer) -> list[tuple[str, dict[str, str]]]:
    ids = {
        "tenant_id": str(customer.tenant_id),
        "connection_id": str(customer.connection_id),
        "audit_id": str(customer.audit_id),
    }
    calls: list[tuple[str, dict[str, str]]] = []
    for method, path in admin_routes():
        if method != "GET":
            continue
        url = re.sub(r"\{([^}]+)\}", lambda m: ids.get(m.group(1), str(uuid.uuid4())), path)
        if path.endswith("/search"):
            calls.append((url, {"q": customer.slug}))
            calls.append((url, {"q": "CANARY"}))
        else:
            calls.append((url, {}))
    assert any(url.endswith("/data/skus") for url, _ in calls)
    return calls


def _keys(value: Any) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in _keys(v)}
    if isinstance(value, list):
        return {k for v in value for k in _keys(v)}
    return set()


async def test_no_admin_response_carries_secret_fields_or_values(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    _, headers = await platform_operator_headers()
    customer, invite_hash = await _seed(seed_customer, db_session)
    opened = await platform_client.post(
        f"/api/v1/admin/tenants/{customer.tenant_id}/support-sessions",
        headers=headers,
        json={"reason": "Checking every console page for leaks"},
    )
    assert opened.status_code == 201, opened.text

    statuses = {}
    for url, params in _requests(customer):
        response = await platform_client.get(url, headers=headers, params=params)
        statuses[url] = response.status_code
        assert response.status_code < 500, (url, response.text)
        if response.headers.get("content-type", "").startswith("application/json"):
            leaked = _keys(response.json()) & FORBIDDEN_KEYS
            assert not leaked, (url, leaked)
        for secret in (PASSWORD_HASH, "CANARY-PASSWORD-HASH", invite_hash, "CANARY-TOKEN"):
            assert secret not in response.text, (url, secret)
    # The walk saw the gated contents, so the secrets check covered real pages.
    gated = [u for u in statuses if "/data/skus" in u or "/error" in u]
    assert all(statuses[u] == 200 for u in gated), statuses


async def test_without_a_session_no_response_carries_customer_contents(
    platform_client, platform_operator_headers, seed_customer, db_session
):
    _, headers = await platform_operator_headers()
    customer, _ = await _seed(seed_customer, db_session)
    seen = 0
    for url, params in _requests(customer):
        response = await platform_client.get(url, headers=headers, params=params)
        assert response.status_code < 500, (url, response.text)
        seen += response.status_code == 200
        for marker in CONTENTS:
            assert marker not in response.text, (url, marker)
    assert seen >= 10
