"""One row per warehouse. Needs coverage for every SKU, so it stays out of the page-only overview."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import IndustryCode
from app.models.inventory import InventoryLevel
from app.services.coverage import coverage
from app.services.decision_builder import latest_completed_run
from app.services.locations import display_name, load_locations, normalize_code


async def stock_version(session: AsyncSession, *, tenant_id: uuid.UUID, industry: str) -> str:
    """Changes whenever stock or the forecast behind coverage changes, so cached totals never lag a write."""
    ind = IndustryCode(industry)
    stock = (
        await session.execute(
            select(
                func.count(),
                func.sum(InventoryLevel.on_hand_units),
                func.sum(InventoryLevel.reserved_units),
                func.sum(InventoryLevel.inbound_units),
                func.max(InventoryLevel.as_of),
                func.max(InventoryLevel.updated_at),
            ).where(InventoryLevel.tenant_id == tenant_id, InventoryLevel.industry == ind)
        )
    ).one()
    run = await latest_completed_run(session, tenant_id, ind)
    return ":".join(str(part) for part in (*stock, run.id if run else "none"))


async def warehouse_summary(
    session: AsyncSession, *, tenant_id: uuid.UUID, industry: str, now: datetime | None = None
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    rows = (
        await session.execute(
            select(
                InventoryLevel.location,
                func.sum(
                    func.greatest(0, InventoryLevel.on_hand_units - InventoryLevel.reserved_units)
                ).label("available"),
                func.sum(InventoryLevel.inbound_units).label("inbound"),
                func.max(InventoryLevel.as_of).label("as_of"),
            )
            .where(
                InventoryLevel.tenant_id == tenant_id,
                InventoryLevel.industry == IndustryCode(industry),
            )
            .group_by(InventoryLevel.location)
        )
    ).all()
    places = {place.code: place for place in await load_locations(session, tenant_id)}
    merged: dict[str, dict[str, Any]] = {}
    for row in rows:
        code = normalize_code(row.location)
        if code is None:
            continue
        item = merged.setdefault(
            code,
            {
                "code": code,
                "raw_names": [],
                "available_units": 0.0,
                "inbound_units": 0.0,
                "needs_stock": 0,
                "overstocked": 0,
                "unknown": 0,
                "as_of": None,
                "skus": set(),
            },
        )
        item["raw_names"].append(row.location)
        item["available_units"] += float(row.available or 0)
        item["inbound_units"] += float(row.inbound or 0)
        if row.as_of is not None and (item["as_of"] is None or row.as_of > item["as_of"]):
            item["as_of"] = row.as_of

    cover = await coverage(session, tenant_id=tenant_id, industry=industry, now=now)
    for sku in cover["skus"]:
        for level in sku["locations"]:
            warehouse = merged.get(normalize_code(level["location"]) or "")
            if warehouse is None or sku["sku_id"] in warehouse["skus"]:
                continue
            warehouse["skus"].add(sku["sku_id"])
            status = level["status"]
            if status in ("critical", "low"):
                warehouse["needs_stock"] += 1
            elif status == "excess":
                warehouse["overstocked"] += 1
            elif status in (None, "unknown"):
                warehouse["unknown"] += 1

    out = []
    for code, item in merged.items():
        place = places.get(code)
        skus = item.pop("skus")
        as_of = item.pop("as_of")
        out.append(
            {
                **item,
                "name": display_name(code, place.name if place else item["raw_names"][0]),
                "kind": str(place.kind) if place else "unconfirmed",
                "sku_count": len(skus),
                "as_of": as_of.isoformat() if as_of else None,
            }
        )
    out.sort(key=lambda row: (-row["available_units"], row["name"]))
    return {"warehouses": out}
