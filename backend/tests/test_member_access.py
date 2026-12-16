"""Per-request member access check (production remediation 2026-12-15, P1-3).

A signed token used to stay valid until it expired, whatever happened to the
member or the workspace in the meantime. These tests pin that a deactivated
member, a suspended workspace or a changed role takes effect on the next
request, with at most one lookup per member per cache window.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

from app.config import get_settings
from app.core.firebase_auth import FirebaseVerifier

READ = "/api/v1/skus?limit=1"


async def _member_id(db_session, tenant_id: uuid.UUID) -> uuid.UUID:
    return await db_session.scalar(
        text("SELECT id FROM users WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )


@pytest.mark.asyncio
async def test_active_member_passes(client, signed_in_workspace):
    _, headers = await signed_in_workspace()

    r = await client.get(READ, headers=headers)

    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_deactivated_member_token_is_refused(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    await db_session.execute(
        text("UPDATE users SET is_active = FALSE WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()

    r = await client.get(READ, headers=headers)

    assert r.status_code == 401, r.text
    assert r.json()["detail"] == "Your access to this workspace has been removed."
    # Lets the app say so instead of "Session expired".
    assert r.json()["code"] == "access_removed"


@pytest.mark.asyncio
async def test_token_for_unknown_member_is_refused(client, signed_in_workspace):
    tenant_id, _ = await signed_in_workspace()
    stranger = str(uuid.uuid4())
    token, _ = FirebaseVerifier(get_settings()).mint_dev_token(
        uid=stranger, puid=stranger, email=None, tid=str(tenant_id), role="owner", ind="fashion"
    )

    r = await client.get(READ, headers={"Authorization": f"Bearer {token}"})

    assert r.status_code == 401, r.text


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["suspended", "cancelled"])
async def test_closed_workspace_token_is_refused(client, db_session, signed_in_workspace, status):
    tenant_id, headers = await signed_in_workspace()
    await db_session.execute(
        text("UPDATE tenants SET status = CAST(:s AS tenant_status) WHERE id = :t"),
        {"s": status, "t": str(tenant_id)},
    )
    await db_session.commit()

    r = await client.get(READ, headers=headers)

    assert r.status_code == 402, r.text


@pytest.mark.asyncio
async def test_role_change_applies_before_token_refresh(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()  # token says admin
    await db_session.execute(
        text("UPDATE users SET role = 'viewer' WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()

    r = await client.post(
        "/api/v1/invites", headers=headers, json={"email": "new@example.com", "role": "analyst"}
    )

    assert r.status_code == 403, r.text
    assert "read-only" in r.json()["detail"]


@pytest.mark.asyncio
async def test_member_check_failure_is_503(client, signed_in_workspace, monkeypatch):
    from app.middleware import tenant_context

    _, headers = await signed_in_workspace()

    async def _down(*args, **kwargs):
        raise ConnectionError("database unavailable")

    monkeypatch.setattr(tenant_context, "load_member_access", _down)

    r = await client.get(READ, headers=headers)

    assert r.status_code == 503, r.text


@pytest.mark.asyncio
async def test_member_access_is_cached(client, signed_in_workspace, monkeypatch):
    from app.core import member_access

    _, headers = await signed_in_workspace()
    calls: list[uuid.UUID] = []
    original = member_access._fetch_member_access

    async def _counting(db, user_id, tenant_id):
        calls.append(user_id)
        return await original(db, user_id, tenant_id)

    monkeypatch.setattr(member_access, "_fetch_member_access", _counting)

    for _ in range(3):
        assert (await client.get(READ, headers=headers)).status_code == 200

    assert len(calls) == 1


@pytest.mark.asyncio
async def test_forget_member_access_forces_a_fresh_lookup(client, db_session, signed_in_workspace):
    from app.core.member_access import forget_member_access

    tenant_id, headers = await signed_in_workspace()
    assert (await client.get(READ, headers=headers)).status_code == 200  # now cached
    await db_session.execute(
        text("UPDATE users SET is_active = FALSE WHERE tenant_id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()

    forget_member_access(await _member_id(db_session, tenant_id))
    r = await client.get(READ, headers=headers)

    assert r.status_code == 401, r.text


@pytest.mark.asyncio
async def test_signing_in_again_picks_up_the_current_role(client, db_session, signed_in_workspace):
    """A member whose role was changed outside the team API (support, a script)
    must see the new role as soon as they sign in again, not up to a minute later."""
    tenant_id, headers = await signed_in_workspace()
    assert (await client.get(READ, headers=headers)).status_code == 200  # admin, cached
    email = await db_session.scalar(
        text("UPDATE users SET role = 'viewer' WHERE tenant_id = :t RETURNING email"),
        {"t": str(tenant_id)},
    )
    slug = await db_session.scalar(
        text("SELECT slug FROM tenants WHERE id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()

    login = await client.post(
        "/api/v1/auth/dev-login",
        json={"email": email, "password": "GoodPass123!", "tenant_slug": slug},
    )
    fresh = {"Authorization": f"Bearer {login.json()['access_token']}"}
    r = await client.post(
        "/api/v1/invites", headers=fresh, json={"email": "new@example.com", "role": "analyst"}
    )

    assert r.status_code == 403, r.text
    assert "read-only" in r.json()["detail"]


async def test_a_lookup_in_flight_when_access_changes_is_not_cached(monkeypatch):
    """Deferred minor (15 Dec): a lookup that read the row before a deactivation
    committed stored its stale "active" after forget_member_access ran, keeping
    the member in for up to the TTL on that process."""
    import asyncio

    from app.core import member_access

    member_access.reset_member_access_cache()
    user, tenant = uuid.uuid4(), uuid.uuid4()
    release = asyncio.Event()
    fetches: list[int] = []

    async def fake_fetch(_db, _user_id, _tenant_id):
        fetches.append(1)
        if len(fetches) == 1:
            await release.wait()  # read the row before the deactivation committed
            return member_access.MemberAccess(True, "analyst", "active")
        return member_access.MemberAccess(False, "analyst", "active")

    monkeypatch.setattr(member_access, "_fetch_member_access", fake_fetch)
    in_flight = asyncio.create_task(
        member_access.load_member_access(None, user_id=user, tenant_id=tenant)
    )
    await asyncio.sleep(0)
    member_access.forget_member_access(user)  # the deactivation commits now
    release.set()

    assert (await in_flight).is_active  # that one request saw the old row
    again = await member_access.load_member_access(None, user_id=user, tenant_id=tenant)
    assert again is not None
    assert again.is_active is False
    assert len(fetches) == 2
    member_access.reset_member_access_cache()
