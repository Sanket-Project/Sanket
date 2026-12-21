"""A customer's integration connections: codes and dates, never tokens or error text."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_CONNECTIONS = text(
    "SELECT id AS connection_id, provider, status, last_sync_at, last_sync_status, error_code, "
    "status_changed_at, created_at, (error_message IS NOT NULL) AS has_error_detail "
    "FROM integration_connections WHERE tenant_id = :t ORDER BY created_at, id"
)


async def tenant_connections(session: AsyncSession, tenant_id: uuid.UUID) -> list[dict[str, Any]]:
    return [dict(r) for r in (await session.execute(_CONNECTIONS, {"t": tenant_id})).mappings()]


# Gated 🔒: the provider's error text can quote customer data.
_ERROR_DETAIL = text(
    "SELECT id AS connection_id, provider, error_code, error_message, status_changed_at "
    "FROM integration_connections WHERE tenant_id = :t AND id = :c"
)


async def error_detail(
    session: AsyncSession, tenant_id: uuid.UUID, connection_id: uuid.UUID
) -> dict[str, Any] | None:
    row = (await session.execute(_ERROR_DETAIL, {"t": tenant_id, "c": connection_id})).mappings()
    found = row.first()
    return dict(found) if found is not None else None
