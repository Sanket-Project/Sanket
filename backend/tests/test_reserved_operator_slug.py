"""The operator workspace's slug is reserved for the CLI (spec §4.1)."""

from app.services.workspace import is_reserved_slug


def test_operator_slug_is_reserved_case_insensitively():
    assert is_reserved_slug("sanket-platform")
    assert is_reserved_slug(" Sanket-Platform ")
    assert not is_reserved_slug("sanket-platformx")


async def test_signup_refuses_the_operator_slug_like_a_taken_one(client):
    response = await client.post("/api/v1/auth/signup", json={
        "email": "someone@example.com", "password": "StrongPass123!", "name": "Someone",
        "tenant_slug": "sanket-platform", "industry": "fashion"})
    assert response.status_code == 409
    assert response.json()["detail"] == "Workspace 'sanket-platform' is not available"
