"""A verified Firebase token's second factor reaches request.state (spec §4.4)."""

import uuid

from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient

from app.core.firebase_auth import FirebaseVerifier, NormalizedIdentity

CLAIMS = {"uid": "u1", "puid": str(uuid.uuid4()), "tid": str(uuid.uuid4()), "role": "owner", "ind": "fashion"}


def test_normalize_surfaces_the_second_factor():
    identity = FirebaseVerifier._normalize(
        {**CLAIMS, "firebase": {"sign_in_second_factor": "totp"}}, source="firebase"
    )
    assert identity["second_factor"] == "totp"


def test_normalize_leaves_single_factor_tokens_without_one():
    assert FirebaseVerifier._normalize(dict(CLAIMS), source="dev")["second_factor"] is None
    assert FirebaseVerifier._normalize({**CLAIMS, "firebase": "not-a-dict"}, source="firebase")["second_factor"] is None


async def test_middleware_copies_the_second_factor(monkeypatch):
    from app.middleware import tenant_context
    from app.middleware.tenant_context import TenantContextMiddleware

    class StubVerifier:
        def verify(self, token):
            return NormalizedIdentity(**CLAIMS, email=None, source="firebase", second_factor="totp")

    monkeypatch.setattr(tenant_context, "get_verifier", lambda: StubVerifier())

    # This test is about copying the second factor; the member check has its
    # own tests (test_member_access.py). There is no database here.
    from app.core.member_access import MemberAccess

    async def _active_member(db, *, user_id, tenant_id):
        return MemberAccess(is_active=True, role="owner", tenant_status="active")

    monkeypatch.setattr(tenant_context, "load_member_access", _active_member)
    app = FastAPI()
    app.state.db = None
    app.add_middleware(TenantContextMiddleware)

    @app.get("/api/v1/probe")
    async def probe(request: Request):
        return {"second_factor": request.state.auth_second_factor}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/api/v1/probe", headers={"Authorization": "Bearer stub"})
    assert response.json() == {"second_factor": "totp"}
