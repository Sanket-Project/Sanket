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


# Gated 🔒: everything below shows SKU codes, product names or import rows.

_SKUS = text(
    "SELECT s.id AS sku_id, s.sku_code, p.name AS product_name, p.category, s.is_active, "
    "s.created_at FROM skus s LEFT JOIN products p ON p.id = s.product_id AND p.tenant_id = s.tenant_id "
    "WHERE s.tenant_id = :t AND (CAST(:q AS text) IS NULL "
    "OR strpos(lower(s.sku_code), lower(CAST(:q AS text))) > 0 "
    "OR strpos(lower(coalesce(p.name, '')), lower(CAST(:q AS text))) > 0) "
    "ORDER BY s.sku_code, s.id LIMIT :limit OFFSET :offset"
)
_SKU_COUNT = text(
    "SELECT count(*) FROM skus s LEFT JOIN products p ON p.id = s.product_id "
    "AND p.tenant_id = s.tenant_id WHERE s.tenant_id = :t AND (CAST(:q AS text) IS NULL "
    "OR strpos(lower(s.sku_code), lower(CAST(:q AS text))) > 0 "
    "OR strpos(lower(coalesce(p.name, '')), lower(CAST(:q AS text))) > 0)"
)
_IMPORTS = text(
    "SELECT a.id AS audit_id, a.action, u.email::text AS user_email, a.occurred_at, "
    "coalesce(a.new_value, '{}'::jsonb) AS detail "
    "FROM audit_log a LEFT JOIN users u ON u.id = a.user_id AND u.tenant_id = a.tenant_id "
    "WHERE a.tenant_id = :t AND a.action = ANY(:imports) "
    "ORDER BY a.occurred_at DESC, a.id DESC LIMIT :limit OFFSET :offset"
)
_IMPORT_COUNT = text(
    "SELECT count(*) FROM audit_log a WHERE a.tenant_id = :t AND a.action = ANY(:imports)"
)


async def quality_report(
    session: AsyncSession, tenant_id: uuid.UUID, industry: str
) -> dict[str, Any]:
    """The full data-quality audit, findings and samples included."""
    return await data_quality_audit.audit(session, tenant_id=tenant_id, industry=industry)


async def sku_page(
    session: AsyncSession, tenant_id: uuid.UUID, *, q: str | None, page: int, page_size: int
) -> dict[str, Any]:
    params = {"t": tenant_id, "q": q or None}
    total = int(await session.scalar(_SKU_COUNT, params) or 0)
    rows = await session.execute(
        _SKUS, {**params, "limit": page_size, "offset": (page - 1) * page_size}
    )
    return {"items": [dict(r) for r in rows.mappings()], "total": total}


async def import_page(
    session: AsyncSession, tenant_id: uuid.UUID, *, page: int, page_size: int
) -> dict[str, Any]:
    params = {"t": tenant_id, "imports": list(IMPORT_ACTIONS)}
    total = int(await session.scalar(_IMPORT_COUNT, params) or 0)
    rows = await session.execute(
        _IMPORTS, {**params, "limit": page_size, "offset": (page - 1) * page_size}
    )
    return {"items": [dict(r) for r in rows.mappings()], "total": total}
