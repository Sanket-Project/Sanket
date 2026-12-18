"""A customer's members and pending invites. Runs inside the tenant's RLS session."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_MEMBERS = text(
    "SELECT id AS user_id, email::text AS email, full_name, role::text AS role, is_active, "
    "last_login_at, created_at FROM users WHERE tenant_id = :t ORDER BY created_at, id"
)
# Never the token hash: an invite's link is a secret the console has no reason to hold.
_PENDING_INVITES = text(
    "SELECT id AS invite_id, email::text AS email, role::text AS role, invitee_name, expires_at, "
    "created_at FROM invites WHERE tenant_id = :t AND status::text = 'pending' "
    "AND expires_at > now() ORDER BY created_at DESC, id"
)


async def tenant_users(
    session: AsyncSession, tenant_id: uuid.UUID
) -> dict[str, list[dict[str, Any]]]:
    members = (await session.execute(_MEMBERS, {"t": tenant_id})).mappings().all()
    invites = (await session.execute(_PENDING_INVITES, {"t": tenant_id})).mappings().all()
    return {"members": [dict(m) for m in members], "pending_invites": [dict(i) for i in invites]}
