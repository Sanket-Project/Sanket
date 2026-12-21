"""A customer's own activity log, newest first: what happened, never the values."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# old_value and new_value can hold customer data; only whether they exist is shown.
_PAGE = text(
    "SELECT a.id AS audit_id, a.action, a.entity_type, a.entity_id, "
    "COALESCE(u.email::text, a.new_value->>'actor_email') AS user_email, "
    "a.occurred_at, (a.old_value IS NOT NULL OR a.new_value IS NOT NULL) AS has_values "
    "FROM audit_log a LEFT JOIN users u ON u.id = a.user_id AND u.tenant_id = a.tenant_id "
    "WHERE a.tenant_id = :t AND (CAST(:action AS text) IS NULL OR a.action = :action "
    "OR starts_with(a.action, CAST(:action AS text) || '.')) "
    "ORDER BY a.occurred_at DESC, a.id DESC LIMIT :limit OFFSET :offset"
)
_COUNT = text(
    "SELECT count(*) FROM audit_log a "
    "WHERE a.tenant_id = :t AND (CAST(:action AS text) IS NULL OR a.action = :action "
    "OR starts_with(a.action, CAST(:action AS text) || '.'))"
)


async def tenant_audit_page(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    *,
    action: str | None,
    page: int,
    page_size: int,
) -> dict[str, Any]:
    params = {"t": tenant_id, "action": action}
    total = int(await session.scalar(_COUNT, params) or 0)
    rows = (
        await session.execute(
            _PAGE, {**params, "limit": page_size, "offset": (page - 1) * page_size}
        )
    ).mappings()
    return {"items": [dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}


# Gated 🔒: the values themselves.
_DETAIL = text(
    "SELECT a.id AS audit_id, a.action, a.entity_type, a.entity_id, "
    "COALESCE(u.email::text, a.new_value->>'actor_email') AS user_email, "
    "a.occurred_at, a.old_value, a.new_value, a.request_id "
    "FROM audit_log a LEFT JOIN users u ON u.id = a.user_id AND u.tenant_id = a.tenant_id "
    "WHERE a.tenant_id = :t AND a.id = :id"
)


async def audit_detail(
    session: AsyncSession, tenant_id: uuid.UUID, audit_id: int
) -> dict[str, Any] | None:
    found = (await session.execute(_DETAIL, {"t": tenant_id, "id": audit_id})).mappings().first()
    return dict(found) if found is not None else None
