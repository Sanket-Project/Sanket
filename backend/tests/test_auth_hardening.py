"""Sign-in hardening (production remediation 2026-12-15, batch 1).

Each test pins one account-takeover or exposure path found by the readiness
audit. Firebase is switched on per test by giving the cached settings a project
id and faking the verifier, so no Firebase project or network is needed.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from sqlalchemy import text

from app.config import get_settings
from app.routers import auth


def _firebase_on(monkeypatch: pytest.MonkeyPatch, identity: dict, **extra) -> SimpleNamespace:
    monkeypatch.setattr(get_settings(), "firebase_project_id", "test-project")
    verifier = SimpleNamespace(
        verify_identity=lambda token: identity,
        set_user_claims=lambda *args, **kwargs: None,
        **extra,
    )
    monkeypatch.setattr(auth, "get_verifier", lambda: verifier)
    return verifier


async def _firebase_uid(db_session, email: str):
    return await db_session.scalar(
        text("SELECT firebase_uid FROM users WHERE email = :e"), {"e": email}
    )


# ── Task 1: /auth/session links by verified email only ──────────────────────


@pytest.mark.asyncio
async def test_session_refuses_email_link_when_unverified(
    client, db_session, signed_in_workspace, monkeypatch
):
    tenant_id, _ = await signed_in_workspace()
    victim = f"admin-{tenant_id.hex[:10]}@test.com"
    _firebase_on(monkeypatch, {"uid": "attacker-uid", "email": victim, "email_verified": False})

    r = await client.post("/api/v1/auth/session", headers={"Authorization": "Bearer t"})

    assert r.status_code == 401, r.text
    assert "verify your email" in r.json()["detail"].lower()
    assert await _firebase_uid(db_session, victim) is None


@pytest.mark.asyncio
async def test_session_refuses_email_link_when_verification_absent(
    client, db_session, signed_in_workspace, monkeypatch
):
    tenant_id, _ = await signed_in_workspace()
    victim = f"admin-{tenant_id.hex[:10]}@test.com"
    _firebase_on(monkeypatch, {"uid": "attacker-uid", "email": victim})

    r = await client.post("/api/v1/auth/session", headers={"Authorization": "Bearer t"})

    assert r.status_code == 401, r.text
    assert await _firebase_uid(db_session, victim) is None


@pytest.mark.asyncio
async def test_session_links_verified_email(client, db_session, signed_in_workspace, monkeypatch):
    tenant_id, _ = await signed_in_workspace()
    owner = f"admin-{tenant_id.hex[:10]}@test.com"
    _firebase_on(monkeypatch, {"uid": "google-uid-1", "email": owner, "email_verified": True})

    r = await client.post("/api/v1/auth/session", headers={"Authorization": "Bearer t"})

    assert r.status_code == 200, r.text
    assert r.json()["email"] == owner
    assert await _firebase_uid(db_session, owner) == "google-uid-1"


@pytest.mark.asyncio
async def test_google_signup_refuses_unverified_email(client, db_session, monkeypatch):
    monkeypatch.setattr(get_settings(), "public_signup_enabled", True)
    _firebase_on(
        monkeypatch,
        {"uid": "squatter-uid", "email": "someone-else@example.com", "email_verified": False},
    )

    r = await client.post(
        "/api/v1/auth/google-signup",
        json={
            "id_token": "t",
            "name": "Squatter",
            "workspace_slug": "squatted-space",
            "industry": "fashion",
        },
    )

    assert r.status_code == 401, r.text
    assert (
        await db_session.scalar(text("SELECT count(*) FROM tenants WHERE slug = 'squatted-space'"))
        == 0
    )


# ── Task 2: /auth/signup never resets an existing Firebase password ─────────


def _must_not_reset(*args, **kwargs):
    raise AssertionError("signup must not call create_or_get_user (it can reset passwords)")


@pytest.mark.asyncio
async def test_signup_refuses_existing_firebase_account(client, db_session, monkeypatch):
    monkeypatch.setattr(get_settings(), "public_signup_enabled", True)
    _firebase_on(
        monkeypatch,
        {},
        create_user_if_absent=lambda **kwargs: None,
        create_or_get_user=_must_not_reset,
    )

    r = await client.post(
        "/api/v1/auth/signup",
        json={
            "name": "Takeover attempt",
            "email": "existing-firebase-user@example.com",
            "password": "AttackerPass123!",
            "tenant_slug": "takeover-space",
            "industry": "fashion",
        },
    )

    assert r.status_code == 409, r.text
    assert "already has an account" in r.json()["detail"]
    assert (
        await db_session.scalar(text("SELECT count(*) FROM tenants WHERE slug = 'takeover-space'"))
        == 0
    )


def test_create_user_if_absent_never_updates_existing(monkeypatch):
    """The verifier helper itself must not touch an existing Firebase user."""
    import firebase_admin.auth as fb_auth

    from app.core.firebase_auth import FirebaseVerifier

    calls: list[str] = []
    existing = SimpleNamespace(uid="existing-uid")
    monkeypatch.setattr(fb_auth, "get_user_by_email", lambda email: existing)
    monkeypatch.setattr(fb_auth, "update_user", lambda *a, **k: calls.append("update"))
    monkeypatch.setattr(fb_auth, "create_user", lambda **k: calls.append("create"))
    verifier = FirebaseVerifier()
    monkeypatch.setattr(verifier, "_settings", SimpleNamespace(firebase_enabled=True))
    monkeypatch.setattr(verifier, "_ensure_admin", lambda: None)

    assert (
        verifier.create_user_if_absent(email="a@example.com", password="x" * 12, display_name="A")
        is None
    )
    assert calls == []


@pytest.mark.asyncio
async def test_signup_removes_new_firebase_user_when_claims_fail(client, db_session, monkeypatch):
    """A half-finished signup must not leave a Firebase account that blocks the retry."""
    monkeypatch.setattr(get_settings(), "public_signup_enabled", True)
    deleted: list[str] = []

    def _claims_fail(*args, **kwargs):
        raise RuntimeError("claims service down")

    verifier = _firebase_on(
        monkeypatch,
        {},
        create_user_if_absent=lambda **kwargs: "fresh-uid",
        delete_user=deleted.append,
    )
    verifier.set_user_claims = _claims_fail

    r = await client.post(
        "/api/v1/auth/signup",
        json={
            "name": "Retry later",
            "email": "retry-later@example.com",
            "password": "GoodPass123!",
            "tenant_slug": "retry-later-space",
            "industry": "fashion",
        },
    )

    assert r.status_code == 502, r.text
    assert deleted == ["fresh-uid"]
    assert (
        await db_session.scalar(
            text("SELECT count(*) FROM tenants WHERE slug = 'retry-later-space'")
        )
        == 0
    )


# ── Task 3: developer sign-in paths exist only in development ───────────────


@pytest.mark.asyncio
async def test_dev_login_404_in_staging(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "app_env", "staging")

    r = await client.post(
        "/api/v1/auth/dev-login",
        json={"email": "anyone@test.com", "password": "Whatever123!", "tenant_slug": "test-tenant"},
    )

    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_session_does_not_auto_provision_in_staging(client, db_session, monkeypatch):
    import uuid

    await db_session.execute(
        text(
            "INSERT INTO tenants (id, slug, display_name, tier, status, industry) "
            "VALUES (:id, 'sanket-dev', 'Dev', 'growth', 'active', 'fashion') "
            "ON CONFLICT (slug) DO NOTHING"
        ),
        {"id": str(uuid.uuid4())},
    )
    await db_session.commit()
    settings = get_settings()
    monkeypatch.setattr(settings, "app_env", "staging")
    monkeypatch.setattr(settings, "public_signup_enabled", True)
    monkeypatch.setattr(
        auth,
        "get_verifier",
        lambda: SimpleNamespace(
            verify_identity=lambda token: {"uid": "stranger", "email": "stranger@example.com"}
        ),
    )

    r = await client.post("/api/v1/auth/session", headers={"Authorization": "Bearer t"})

    assert r.status_code == 401, r.text
    assert (
        await db_session.scalar(
            text("SELECT count(*) FROM users WHERE email='stranger@example.com'")
        )
        == 0
    )


def _dev_token(settings) -> str:
    from app.core.firebase_auth import FirebaseVerifier

    token, _ = FirebaseVerifier(settings).mint_dev_token(
        uid="u", puid="u", email="u@example.com", tid="t", role="admin", ind="fashion"
    )
    return token


def test_dev_token_rejected_outside_development():
    """A deployment that is not development must not accept HS256 dev tokens:
    whoever knows (or guesses) JWT_SECRET could otherwise forge any identity."""
    from app.core.firebase_auth import FirebaseVerifier, TokenVerificationError

    development = get_settings().model_copy(update={"app_env": "development"})
    staging = get_settings().model_copy(update={"app_env": "staging"})
    token = _dev_token(development)

    with pytest.raises(TokenVerificationError):
        FirebaseVerifier(staging).verify_identity(token)


def test_dev_token_not_minted_outside_development():
    staging = get_settings().model_copy(update={"app_env": "staging"})

    with pytest.raises(RuntimeError):
        _dev_token(staging)


@pytest.mark.asyncio
async def test_sandbox_without_firebase_is_unavailable_outside_development(
    client, db_session, test_tenant_id, monkeypatch
):
    import uuid

    from app.core.security import hash_password

    await db_session.execute(
        text(
            "INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, is_active) "
            "VALUES (:id, :t, 'sandbox-staging@test.com', :h, 'Sandbox', 'admin', TRUE) "
            "ON CONFLICT DO NOTHING"
        ),
        {
            "id": str(uuid.uuid4()),
            "t": str(test_tenant_id),
            "h": hash_password("Irrelevant1!", get_settings()),
        },
    )
    await db_session.commit()
    settings = get_settings()
    monkeypatch.setattr(settings, "sandbox_tenant_slug", "test-tenant")
    monkeypatch.setattr(settings, "sandbox_email", "sandbox-staging@test.com")
    monkeypatch.setattr(settings, "app_env", "staging")

    r = await client.post("/api/v1/auth/sandbox-session")

    assert r.status_code == 503, r.text
    assert "access_token" not in r.text


@pytest.mark.asyncio
async def test_signup_removes_new_firebase_user_when_saving_fails(client, db_session, monkeypatch):
    """If the account row cannot be saved after Firebase created the user, the
    Firebase user must go too, or the person is locked out for good: signup
    then says "already has an account" and sign-in finds no member."""
    from sqlalchemy.ext.asyncio import AsyncSession

    monkeypatch.setattr(get_settings(), "public_signup_enabled", True)
    deleted: list[str] = []
    _firebase_on(
        monkeypatch,
        {},
        create_user_if_absent=lambda **kwargs: "fresh-uid-2",
        delete_user=deleted.append,
    )

    async def _commit_fails(self):
        raise RuntimeError("database went away")

    monkeypatch.setattr(AsyncSession, "commit", _commit_fails)

    r = await client.post(
        "/api/v1/auth/signup",
        json={
            "name": "Unlucky timing",
            "email": "unlucky-timing@example.com",
            "password": "GoodPass123!",
            "tenant_slug": "unlucky-timing-space",
            "industry": "fashion",
        },
    )

    assert r.status_code >= 500, r.text
    assert deleted == ["fresh-uid-2"]


@pytest.mark.asyncio
async def test_session_tells_a_removed_member_why(
    client, db_session, signed_in_workspace, monkeypatch
):
    """The Firebase token already proves who this is, so the true reason leaks
    nothing; "Invalid email or password" sent removed members in circles."""
    tenant_id, _ = await signed_in_workspace()
    member = f"admin-{tenant_id.hex[:10]}@test.com"
    await db_session.execute(
        text("UPDATE users SET is_active = FALSE WHERE email = :e"), {"e": member}
    )
    await db_session.commit()
    _firebase_on(monkeypatch, {"uid": "member-uid", "email": member, "email_verified": True})

    r = await client.post("/api/v1/auth/session", headers={"Authorization": "Bearer t"})

    assert r.status_code == 403, r.text
    assert "access to this workspace has been removed" in r.json()["detail"]
