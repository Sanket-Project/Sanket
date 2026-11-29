"""One rule for "does this stock position need attention?".

Shared by the Inventory filter, its counts, the warehouse cards and (in
TypeScript, `storeStatus` in pages/Inventory.tsx) the row labels, so a SKU
listed under "Needs stock" never reads "Enough stock".
"""

from __future__ import annotations

from typing import Any

ATTENTION_STATUSES: dict[str, set[str]] = {
    "needs": {"critical", "low"},
    "excess": {"excess"},
    "unknown": {"unknown"},
}


def location_attention(loc: dict[str, Any]) -> str:
    status = loc.get("status")
    if status == "healthy" and (loc.get("location_demand") or {}).get("weekly_units") == 0:
        return "healthy"
    if loc.get("cover_days") is None or status is None:
        return "unknown"
    return str(status)


def in_location(loc: dict[str, Any], location: str) -> bool:
    """Whether a coverage location falls inside the page's location filter."""
    return not location or str(loc.get("location") or "").strip().lower() == location.strip().lower()
