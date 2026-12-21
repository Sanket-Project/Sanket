"""Per-request check that a token's member and workspace are still allowed in.

A verified token proves who signed in, not that they still belong. Without
this check a removed member, a suspended workspace or a demoted admin kept
their old access until the token expired (audit 2026-12-15, P1-3).

One indexed lookup per member, cached in-process for ``ACCESS_TTL_S``. Team
changes call :func:`forget_member_access` so they apply at once in this
process; other processes pick them up within the TTL, and the member's
Firebase refresh tokens are revoked as well.
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass

from sqlalchemy import text

ACCESS_TTL_S = 60.0
_CACHE_MAX = 50_000


@dataclass(frozen=True)
class MemberAccess:
    is_active: bool
    role: str
    tenant_status: str


_cache: dict[tuple[uuid.UUID, uuid.UUID], tuple[float, MemberAccess | None]] = {}
# Bumped by forget_member_access. A lookup stores its result only if no change
# happened while it was reading, so a read from before a deactivation cannot
# be cached after it. Grows only with team changes, so it is never trimmed.
_generation: dict[uuid.UUID, int] = {}


async def _fetch_member_access(db, user_id: uuid.UUID, tenant_id: uuid.UUID) -> MemberAccess | None:
    async with db.session(str(tenant_id)) as session:
        row = (
            await session.execute(
                text(
                    "SELECT u.is_active, u.role::text, t.status::text "
                    "FROM users u JOIN tenants t ON t.id = u.tenant_id "
                    "WHERE u.id = :user_id AND u.tenant_id = :tenant_id"
                ),
                {"user_id": str(user_id), "tenant_id": str(tenant_id)},
            )
        ).first()
    if row is None:
        return None
    return MemberAccess(is_active=bool(row[0]), role=str(row[1]), tenant_status=str(row[2]))


async def load_member_access(
    db, *, user_id: uuid.UUID, tenant_id: uuid.UUID, fresh: bool = False
) -> MemberAccess | None:
    """Return the member's current access, or ``None`` if no such member.

    Raises whatever the database raises; the caller must not treat a failed
    lookup as permission.
    """
    key = (user_id, tenant_id)
    now = time.monotonic()
    hit = _cache.get(key)
    if not fresh and hit is not None and now - hit[0] < ACCESS_TTL_S:
        return hit[1]
    generation = _generation.get(user_id, 0)
    access = await _fetch_member_access(db, user_id, tenant_id)
    if _generation.get(user_id, 0) != generation:
        return access  # access changed mid-read: answer this request, cache nothing
    if len(_cache) >= _CACHE_MAX:
        _cache.clear()
    _cache[key] = (now, access)
    return access


def forget_member_access(user_id: uuid.UUID) -> None:
    """Drop every cached entry for this member so the next request re-checks."""
    _generation[user_id] = _generation.get(user_id, 0) + 1
    for key in [k for k in _cache if k[0] == user_id]:
        _cache.pop(key, None)


def reset_member_access_cache() -> None:
    """Empty the cache (test isolation)."""
    _cache.clear()
    _generation.clear()
