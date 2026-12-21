"""A customer's external signals, counted by type and status (no payloads)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_TOTALS = text(
    "SELECT count(*) AS total, "
    "count(*) FILTER (WHERE created_at >= now() - interval '30 days') AS last_30d, "
    "max(created_at) AS last_arrival_at FROM external_signals WHERE tenant_id = :t"
)
_BY_TYPE = text(
    "SELECT signal_type::text AS signal_type, status::text AS status, count(*) AS count "
    "FROM external_signals WHERE tenant_id = :t GROUP BY 1, 2 ORDER BY 1, 2"
)


async def tenant_signals(session: AsyncSession, tenant_id: uuid.UUID) -> dict[str, Any]:
    totals = dict((await session.execute(_TOTALS, {"t": tenant_id})).mappings().one())
    by_type = [dict(r) for r in (await session.execute(_BY_TYPE, {"t": tenant_id})).mappings()]
    return {**totals, "by_type": by_type}
