"""The per-tenant path (spec §5.5): work for one customer runs as sanket_app under RLS.

Every ``/admin/tenants/{tenant_id}/…`` handler opens ``db.session(tenant_id)``
and reads the tenant's own row there. Row-level security returns the row only
for that tenant, so the console needs no extra grant to read one customer, and
anything it reads in that session belongs to the tenant named in the URL. A
missing row, or the operator workspace, is a plain 404.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from fastapi import HTTPException, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode

_READ_TENANT = text(
    "SELECT id, slug::text AS slug, display_name, account_kind::text AS account_kind, "
    "status::text AS status, industry::text AS industry, tier::text AS tier, created_at, "
    "trial_ends_at, contract_ends_at, max_skus, max_users::integer AS max_users, "
    "settings->'onboarding'->>'status' AS onboarding_status, "
    "settings->'onboarding'->>'completed_at' AS onboarding_completed_at "
    "FROM tenants WHERE id = :t"
)
_BIND = text("SELECT set_config('app.current_tenant_id', :t, true)")


@dataclass(frozen=True)
class TenantRef:
    id: uuid.UUID
    slug: str
    display_name: str
    account_kind: str
    status: str
    industry: IndustryCode
    tier: str
    created_at: datetime
    trial_ends_at: datetime | None
    contract_ends_at: datetime | None
    max_skus: int | None
    max_users: int | None
    onboarding_status: str | None
    onboarding_completed_at: datetime | None


def _json_time(value: Any) -> datetime | None:
    """A timestamp stored as JSON text, or None when it is absent or unreadable."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


async def _read(session: AsyncSession, tenant_id: uuid.UUID) -> TenantRef | None:
    row = (await session.execute(_READ_TENANT, {"t": tenant_id})).mappings().first()
    if row is None or row["account_kind"] == "operator":
        return None
    fields = dict(row)
    fields["industry"] = IndustryCode(fields["industry"])
    fields["onboarding_completed_at"] = _json_time(fields["onboarding_completed_at"])
    return TenantRef(**fields)


async def bind_tenant(session: AsyncSession, tenant_id: uuid.UUID) -> TenantRef | None:
    """Scope an already-open transaction to ``tenant_id`` and read its row; None when absent."""
    await session.execute(_BIND, {"t": str(tenant_id)})
    return await _read(session, tenant_id)


@asynccontextmanager
async def tenant_session(
    request: Request, tenant_id: uuid.UUID
) -> AsyncIterator[tuple[AsyncSession, TenantRef]]:
    """A session scoped to ``tenant_id``; 404 when the tenant is unknown or the operator's."""
    async with request.app.state.db.session(str(tenant_id)) as session:
        ref = await _read(session, tenant_id)
        if ref is None:
            raise HTTPException(status_code=404, detail="Not Found")
        yield session, ref
