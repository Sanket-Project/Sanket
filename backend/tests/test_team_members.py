"""Settings → Team lists the workspace's people, and only its own (spec D-D2)."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.asyncio


async def test_members_lists_this_workspace_only(client, signed_in_workspace) -> None:
    tenant_a, headers_a = await signed_in_workspace("fashion")
    _tenant_b, _headers_b = await signed_in_workspace("fashion")

    r = await client.get("/api/v1/invites/members", headers=headers_a)
    assert r.status_code == 200, r.text
    members = r.json()["members"]
    assert len(members) == 1
    assert members[0]["role"] == "admin"
    assert members[0]["email"].endswith("@test.com")
    assert set(members[0]) == {"id", "full_name", "email", "role", "is_active", "last_login_at"}
