"""Team members API (production remediation 2026-12-15, P1-3).

Owners and admins can see their workspace's members, change a member's role
and deactivate or reactivate them. Every change is audited, ends the member's
sessions and applies on their next request.
"""

from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy import text

from app.config import get_settings
from app.core.security import hash_password

MEMBERS = "/api/v1/team/members"
PASSWORD = "GoodPass123!"


async def _slug(db_session, tenant_id: uuid.UUID) -> str:
    return await db_session.scalar(
        text("SELECT slug FROM tenants WHERE id = :t"), {"t": str(tenant_id)}
    )


async def _member(
    client, db_session, tenant_id: uuid.UUID, role: str, *, active: bool = True, login: bool = True
) -> tuple[uuid.UUID, dict[str, str] | None]:
    member_id = uuid.uuid4()
    email = f"{role}-{member_id.hex[:8]}@test.com"
    await db_session.execute(
        text(
            "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, is_active) "
            "VALUES (:id, :t, :e, :h, :n, CAST(:r AS user_role), :a)"
        ),
        {
            "id": str(member_id),
            "t": str(tenant_id),
            "e": email,
            "h": hash_password(PASSWORD, get_settings()),
            "n": f"Synthetic {role}",
            "r": role,
            "a": active,
        },
    )
    await db_session.commit()
    if not login:
        return member_id, None
    r = await client.post(
        "/api/v1/auth/dev-login",
        json={
            "email": email,
            "password": PASSWORD,
            "tenant_slug": await _slug(db_session, tenant_id),
        },
    )
    assert r.status_code == 200, r.text
    return member_id, {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _admin_id(db_session, tenant_id: uuid.UUID) -> uuid.UUID:
    return await db_session.scalar(
        text("SELECT id FROM users WHERE tenant_id = :t AND email LIKE 'admin-%'"),
        {"t": str(tenant_id)},
    )


async def _audit_actions(db_session, tenant_id: uuid.UUID, entity_id: uuid.UUID) -> list[str]:
    rows = await db_session.scalars(
        text(
            "SELECT action FROM audit_log WHERE tenant_id = :t AND entity_id = :e "
            "AND action IN ('user.role_change', 'user.deactivate', 'user.reactivate') ORDER BY id"
        ),
        {"t": str(tenant_id), "e": str(entity_id)},
    )
    return list(rows)


@pytest.mark.asyncio
async def test_list_members_returns_only_this_workspace(client, db_session, signed_in_workspace):
    tenant_a, headers_a = await signed_in_workspace()
    tenant_b, _ = await signed_in_workspace()
    analyst_id, _ = await _member(client, db_session, tenant_a, "analyst", login=False)

    r = await client.get(MEMBERS, headers=headers_a)

    assert r.status_code == 200, r.text
    members = r.json()["members"]
    ids = {m["id"] for m in members}
    assert str(analyst_id) in ids
    assert str(await _admin_id(db_session, tenant_b)) not in ids
    assert {"id", "email", "full_name", "role", "is_active", "last_login_at", "created_at"} <= set(
        members[0]
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["analyst", "viewer"])
async def test_non_admins_cannot_manage_team(client, db_session, signed_in_workspace, role):
    tenant_id, _ = await signed_in_workspace()
    _, headers = await _member(client, db_session, tenant_id, role)
    target = await _admin_id(db_session, tenant_id)

    listed = await client.get(MEMBERS, headers=headers)
    changed = await client.patch(f"{MEMBERS}/{target}", headers=headers, json={"is_active": False})

    assert listed.status_code == 403, listed.text
    assert changed.status_code == 403, changed.text


@pytest.mark.asyncio
async def test_cannot_change_self(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    me = await _admin_id(db_session, tenant_id)

    r = await client.patch(f"{MEMBERS}/{me}", headers=headers, json={"role": "viewer"})

    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_empty_change_is_rejected(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    analyst_id, _ = await _member(client, db_session, tenant_id, "analyst", login=False)

    r = await client.patch(f"{MEMBERS}/{analyst_id}", headers=headers, json={})

    assert r.status_code == 422, r.text


@pytest.mark.asyncio
async def test_api_service_role_cannot_be_assigned(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    analyst_id, _ = await _member(client, db_session, tenant_id, "analyst", login=False)

    r = await client.patch(f"{MEMBERS}/{analyst_id}", headers=headers, json={"role": "api_service"})

    assert r.status_code == 422, r.text


@pytest.mark.asyncio
async def test_admin_cannot_change_an_owner(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()  # signed in as admin
    owner_id, _ = await _member(client, db_session, tenant_id, "owner", login=False)

    r = await client.patch(f"{MEMBERS}/{owner_id}", headers=headers, json={"is_active": False})

    assert r.status_code == 403, r.text
    assert "only an owner" in r.json()["detail"].lower()


@pytest.mark.asyncio
async def test_admin_cannot_grant_owner(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    analyst_id, _ = await _member(client, db_session, tenant_id, "analyst", login=False)

    r = await client.patch(f"{MEMBERS}/{analyst_id}", headers=headers, json={"role": "owner"})

    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_admin_changes_an_analysts_role(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    analyst_id, analyst_headers = await _member(client, db_session, tenant_id, "analyst")

    r = await client.patch(f"{MEMBERS}/{analyst_id}", headers=headers, json={"role": "viewer"})

    assert r.status_code == 200, r.text
    assert r.json()["role"] == "viewer"
    assert await _audit_actions(db_session, tenant_id, analyst_id) == ["user.role_change"]
    # The new role applies to the member's very next request, old token or not.
    write = await client.post(
        "/api/v1/invites",
        headers=analyst_headers,
        json={"email": "x@example.com", "role": "viewer"},
    )
    assert write.status_code == 403
    assert "read-only" in write.json()["detail"]


@pytest.mark.asyncio
async def test_owner_can_demote_other_owner(client, db_session, signed_in_workspace):
    tenant_id, _ = await signed_in_workspace()
    _, owner_headers = await _member(client, db_session, tenant_id, "owner")
    other_owner, _ = await _member(client, db_session, tenant_id, "owner", login=False)

    r = await client.patch(
        f"{MEMBERS}/{other_owner}", headers=owner_headers, json={"role": "admin"}
    )

    assert r.status_code == 200, r.text
    assert r.json()["role"] == "admin"


@pytest.mark.asyncio
async def test_mutual_owner_demotion_leaves_an_owner(
    client, db_session, signed_in_workspace, monkeypatch
):
    """Two owners demoting each other at the same moment must not leave the
    workspace with no owner."""
    tenant_id, _ = await signed_in_workspace()
    owner_a, headers_a = await _member(client, db_session, tenant_id, "owner")
    owner_b, headers_b = await _member(client, db_session, tenant_id, "owner")
    # Make the two changes overlap: each waits (up to 2 s) for the other just
    # before writing its audit row, i.e. after its owner check. With the owner
    # rows locked the second request cannot get that far until the first has
    # committed, so the wait times out and the requests run one after another.
    from app.routers import team

    barrier = asyncio.Barrier(2)
    original_record = team.audit.record

    async def _rendezvous(*args, **kwargs):
        try:
            await asyncio.wait_for(barrier.wait(), timeout=2)
        except (TimeoutError, asyncio.BrokenBarrierError):
            pass
        return await original_record(*args, **kwargs)

    monkeypatch.setattr(team.audit, "record", _rendezvous)

    results = await asyncio.gather(
        client.patch(f"{MEMBERS}/{owner_b}", headers=headers_a, json={"role": "admin"}),
        client.patch(f"{MEMBERS}/{owner_a}", headers=headers_b, json={"role": "admin"}),
    )

    owners = await db_session.scalar(
        text("SELECT count(*) FROM users WHERE tenant_id = :t AND role = 'owner' AND is_active"),
        {"t": str(tenant_id)},
    )
    assert owners >= 1, [r.text for r in results]
    assert sorted(r.status_code for r in results)[0] == 200


@pytest.mark.asyncio
async def test_deactivated_member_is_locked_out(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    analyst_id, analyst_headers = await _member(client, db_session, tenant_id, "analyst")
    assert (await client.get("/api/v1/skus?limit=1", headers=analyst_headers)).status_code == 200

    r = await client.patch(f"{MEMBERS}/{analyst_id}", headers=headers, json={"is_active": False})

    assert r.status_code == 200, r.text
    assert r.json()["is_active"] is False
    assert await _audit_actions(db_session, tenant_id, analyst_id) == ["user.deactivate"]
    after = await client.get("/api/v1/skus?limit=1", headers=analyst_headers)
    assert after.status_code == 401


@pytest.mark.asyncio
async def test_reactivate_respects_seat_limit(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    gone, _ = await _member(client, db_session, tenant_id, "analyst", active=False, login=False)
    await db_session.execute(
        text("UPDATE tenants SET max_users = 1 WHERE id = :t"), {"t": str(tenant_id)}
    )
    await db_session.commit()

    r = await client.patch(f"{MEMBERS}/{gone}", headers=headers, json={"is_active": True})

    assert r.status_code == 409, r.text
    assert "seat" in r.json()["detail"].lower()


@pytest.mark.asyncio
async def test_seat_checks_count_under_a_workspace_lock(
    client, db_session, signed_in_workspace, monkeypatch
):
    """Deferred minor (15 Dec): two invites or reactivations at once could both
    take the last seat. Both now count under one per-workspace lock held to commit."""
    from app.routers import invites as invite_routes

    tenant_id, headers = await signed_in_workspace()
    gone, _ = await _member(client, db_session, tenant_id, "analyst", active=False, login=False)
    calls: list[tuple[str, str]] = []
    real_lock, real_count = (
        invite_routes.__dict__.get("advisory_xact_lock"),
        invite_routes._seats_used,
    )

    async def lock(session, key):
        calls.append(("lock", key))
        await real_lock(session, key)

    async def count(session, tid):
        calls.append(("count", str(tid)))
        return await real_count(session, tid)

    monkeypatch.setattr(invite_routes, "advisory_xact_lock", lock, raising=False)
    monkeypatch.setattr(invite_routes, "_seats_used", count)

    r = await client.patch(f"{MEMBERS}/{gone}", headers=headers, json={"is_active": True})
    assert r.status_code == 200, r.text
    r = await client.post(
        "/api/v1/invites",
        headers=headers,
        json={"email": "seat-lock@example.com", "role": "viewer"},
    )
    assert r.status_code == 201, r.text

    seat = (("lock", f"sanket:seats:{tenant_id}"), ("count", str(tenant_id)))
    assert calls == [*seat, *seat]


@pytest.mark.asyncio
async def test_reactivate_within_seat_limit(client, db_session, signed_in_workspace):
    tenant_id, headers = await signed_in_workspace()
    gone, _ = await _member(client, db_session, tenant_id, "analyst", active=False, login=False)

    r = await client.patch(f"{MEMBERS}/{gone}", headers=headers, json={"is_active": True})

    assert r.status_code == 200, r.text
    assert await _audit_actions(db_session, tenant_id, gone) == ["user.reactivate"]


@pytest.mark.asyncio
async def test_member_of_another_workspace_is_404(client, db_session, signed_in_workspace):
    _, headers_a = await signed_in_workspace()
    tenant_b, _ = await signed_in_workspace()
    outsider = await _admin_id(db_session, tenant_b)

    other = await client.patch(
        f"{MEMBERS}/{outsider}", headers=headers_a, json={"is_active": False}
    )
    unknown = await client.patch(
        f"{MEMBERS}/{uuid.uuid4()}", headers=headers_a, json={"is_active": False}
    )

    assert other.status_code == 404, other.text
    assert unknown.status_code == 404, unknown.text
    still = await db_session.scalar(
        text("SELECT is_active FROM users WHERE id = :u"), {"u": str(outsider)}
    )
    assert still is True


@pytest.mark.asyncio
async def test_team_works_without_a_subscription(client, db_session, make_tenant):
    """Offboarding someone must not depend on having paid."""
    tenant_id = await make_tenant()
    _, headers = await _member(client, db_session, tenant_id, "owner")

    r = await client.get(MEMBERS, headers=headers)

    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_change_ends_the_members_firebase_sessions(
    client, db_session, signed_in_workspace, monkeypatch
):
    from app.routers import team

    tenant_id, headers = await signed_in_workspace()
    analyst_id, _ = await _member(client, db_session, tenant_id, "analyst", login=False)
    await db_session.execute(
        text("UPDATE users SET firebase_uid = 'fb-analyst' WHERE id = :u"), {"u": str(analyst_id)}
    )
    await db_session.commit()
    revoked: list[str] = []
    monkeypatch.setattr(get_settings(), "firebase_project_id", "test-project")
    monkeypatch.setattr(
        team, "get_verifier", lambda: SimpleNamespace(revoke_refresh_tokens=revoked.append)
    )

    r = await client.patch(f"{MEMBERS}/{analyst_id}", headers=headers, json={"is_active": False})

    assert r.status_code == 200, r.text
    assert revoked == ["fb-analyst"]
