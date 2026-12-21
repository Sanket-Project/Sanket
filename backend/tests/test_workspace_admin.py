import pytest

from tests.conftest import grant_active_subscription
from tests.platform_fixtures import customer_headers  # noqa: F401


@pytest.mark.parametrize("role", ["viewer", "analyst", "admin", "owner"])
async def test_workspace_administration(client, db_session, customer_headers, role):  # noqa: F811
    tenant, _, headers = await customer_headers(role)
    await grant_active_subscription(db_session, tenant)
    allowed = role in ("admin", "owner")
    for method, path, body, success in [
        ("GET", "/invites", None, 200),
        ("PUT", "/industry/profile", {}, 200),
        ("POST", "/integrations/rest_api/connect", {"credentials": {}}, 200),
        ("DELETE", "/integrations/rest_api", None, 200),
        # Invalid input must reach validation only for a permitted role.
        ("POST", "/integrations/shopify/connect", {}, 422),
        ("POST", "/management/roi/email", {}, 422),
        ("POST", "/management/supplier/invalid/email", {}, 422),
        ("POST", "/integrations/shopify/sync", None, 422),
        ("POST", "/integrations/unknown/sync", None, 404),
        ("DELETE", "/integrations/shopify", None, 200),
    ]:
        result = await client.request(method, "/api/v1" + path, json=body, headers=headers)
        assert result.status_code == (success if allowed else 403), (role, path, result.status_code)
