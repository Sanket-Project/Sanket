"""GET /admin/me and POST /admin/session (spec §9)."""

from sqlalchemy import text

from tests.platform_fixtures import make_operator, operator_headers, operator_tenant  # noqa: F401


async def test_me_describes_the_operator(client, operator_headers):
    user_id, headers = await operator_headers("support")
    response = await client.get("/api/v1/admin/me", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user_id"] == str(user_id)
    assert body["role"] == "support"
    assert body["permissions"] == ["platform:read", "support:open"]
    assert body["mfa_required"] is False
    assert body["mfa_satisfied"] is True
    assert body["environment"] == "development"
    assert set(body) == {"user_id", "email", "full_name", "role", "permissions", "mfa_required",
                         "mfa_satisfied", "environment", "git_sha"}


async def test_session_records_a_console_sign_in(client, operator_headers, db_session):
    user_id, headers = await operator_headers("admin")
    response = await client.post("/api/v1/admin/session", headers=headers)
    assert response.status_code == 200, response.text
    count = await db_session.scalar(text(
        "SELECT count(*) FROM platform_audit_events WHERE actor_user_id = :u "
        "AND action = 'platform.console.sign_in' AND outcome = 'success'"
    ), {"u": user_id})
    assert count == 1


def test_admin_writes_use_the_heavy_rate_limit_bucket():
    from app.middleware.rate_limit import RateLimitMiddleware

    limiter = object.__new__(RateLimitMiddleware)
    assert limiter._is_heavy("/api/v1/admin/tenants", "POST") is True
    assert limiter._is_heavy("/api/v1/admin/tenants", "GET") is False
