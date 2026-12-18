"""A customer's data coverage and quality summary. Runs inside the tenant's RLS session.

The quality summary keeps the five headline figures only: findings name SKU codes,
which the console shows only inside a support session.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.import_actions import IMPORT_ACTIONS
from app.services import data_quality_audit

_COVERAGE = text(
    "SELECT "
    "(SELECT count(*) FROM skus s WHERE s.tenant_id = :t AND s.is_active) AS active_skus, "
    "(SELECT count(*) FROM products p WHERE p.tenant_id = :t) AS products, "
    "(SELECT count(*) FROM locations l WHERE l.tenant_id = :t AND l.is_active) AS active_locations, "
    "hs.sales_rows, hs.first_sale_at, hs.last_sale_at, hs.weeks_covered, "
    "(SELECT max(a.occurred_at) FROM audit_log a "
    " WHERE a.tenant_id = :t AND a.action = ANY(:imports)) AS last_import_at "
    "FROM (SELECT count(*) AS sales_rows, min(h.sale_time) AS first_sale_at, "
    "      max(h.sale_time) AS last_sale_at, "
    "      count(DISTINCT date_trunc('week', h.sale_time)) AS weeks_covered "
    "      FROM historical_sales h WHERE h.tenant_id = :t) hs"
)


async def data_coverage(
    session: AsyncSession, tenant_id: uuid.UUID, industry: str
) -> dict[str, Any]:
    row = dict(
        (await session.execute(_COVERAGE, {"t": tenant_id, "imports": list(IMPORT_ACTIONS)}))
        .mappings()
        .one()
    )
    if not row["sales_rows"]:
        row["weeks_covered"] = None

    quality: dict[str, Any] | None = None
    reason: str | None = None
    try:
        # A savepoint, so a failed check cannot abort the tab's transaction.
        async with session.begin_nested():
            result = await data_quality_audit.audit(session, tenant_id=tenant_id, industry=industry)
        quality = {
            "score": result["health_score"],
            "grade": result["grade"],
            "critical": result["critical"],
            "warnings": result["warnings"],
            "issues_found": result["issues_found"],
        }
    except Exception as exc:  # the tab still answers; the reason says what failed
        reason = f"Data quality could not be checked: {type(exc).__name__}"
    return {**row, "quality": quality, "quality_unavailable_reason": reason}
