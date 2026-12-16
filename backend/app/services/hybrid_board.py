"""Reads a completed hybrid run for the board. Advice never comes from here."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.calendar import current_week_start
from app.models.enums import IndustryCode


@dataclass(frozen=True, slots=True)
class HybridRun:
    id: uuid.UUID
    completed_at: datetime | None
    shift_pct: float
    drivers: list[dict]


async def latest_hybrid(
    session: AsyncSession, tenant_id: uuid.UUID, industry: IndustryCode
) -> HybridRun | None:
    row = (
        await session.execute(
            text("""
        SELECT id, completed_at, result->'explanation' AS explanation
        FROM hybrid_forecast_runs
        WHERE tenant_id=:t AND industry=CAST(:i AS industry_code)
          AND status='completed' AND result IS NOT NULL
        ORDER BY completed_at DESC NULLS LAST LIMIT 1
    """),
            {"t": tenant_id, "i": str(industry)},
        )
    ).first()
    if row is None:
        return None
    explanation = row.explanation or {}
    return HybridRun(
        row.id,
        row.completed_at,
        round(float(explanation.get("median_shift_pct", 0)) * 100, 1),
        list(explanation.get("drivers") or []),
    )


async def hybrid_weeks(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    run_id: uuid.UUID,
    ids: list[uuid.UUID],
    now: datetime,
    limit: int = 8,
) -> dict[uuid.UUID, list[dict]]:
    """One page of SKUs from the stored run. Weeks already past are dropped."""
    if not ids:
        return {}
    rows = (
        await session.execute(
            text("""
        SELECT series FROM hybrid_forecast_runs r, jsonb_array_elements(r.result->'series') AS series
        WHERE r.id=:r AND r.tenant_id=:t AND series->>'sku_id' = ANY(CAST(:ids AS text[]))
    """),
            {"r": run_id, "t": tenant_id, "ids": [str(sku) for sku in ids]},
        )
    ).all()
    week = current_week_start(now).isoformat()
    out: dict[uuid.UUID, list[dict]] = {}
    for row in rows:
        item = row.series
        points = [
            {"week": ds[:10], "p10": float(p10), "p50": float(p50), "p90": float(p90)}
            for ds, p10, p50, p90 in zip(
                item["ds"], item["p10"], item["p50"], item["p90"], strict=False
            )
            if ds[:10] >= week
        ]
        out[uuid.UUID(item["sku_id"])] = points[:limit]
    return out
