"""Demand estimates for SKUs that have never sold, from similar SKUs that have.

Hybrid scenarios only. A new SKU's weekly demand is taken to look like the
middle of its comparable SKUs' forecasts: the same product first (its sibling
sizes and colours), else the same category, else the whole catalogue of the
tenant's industry. The band is the spread between those SKUs, so it is wide on
purpose. Peers are only ever the request's own tenant's SKUs: the caller passes
forecasts from one tenant's RLS-scoped panel.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

_SCOPES = ("product", "category")
#: external_id of the product imports hang SKUs off when a file names none.
CATCH_ALL_PRODUCT = "__imported__"


@dataclass(frozen=True, slots=True)
class ComparableEstimate:
    p10: np.ndarray
    p50: np.ndarray
    p90: np.ndarray
    peer_scope: str  # "product" | "category" | "catalogue"
    peer_count: int


def _key(value) -> str | None:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return None
    text = str(value).strip()
    return text or None


def estimate_from_comparables(
    *,
    targets: list[str],
    forecasts: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    metadata: pd.DataFrame,
    min_peers: int,
) -> dict[str, ComparableEstimate]:
    """Estimate each target from the forecasts of at least ``min_peers`` similar SKUs.

    ``forecasts`` maps a forecast SKU to its (p10, p50, p90) arrays over the
    same weeks. ``metadata`` has ``unique_id``, ``product_id`` and ``category``.
    Targets with too few comparable SKUs at every level are left out.
    """
    if not targets or len(forecasts) < min_peers:
        return {}
    groups: dict[str, dict[str, str | None]] = {}
    if metadata is not None and not metadata.empty:
        for row in metadata.itertuples(index=False):
            if _key(getattr(row, "product_external_id", None)) == CATCH_ALL_PRODUCT:
                continue  # "Imported items" says nothing about what a SKU is like
            groups[str(row.unique_id)] = {
                "product": _key(getattr(row, "product_id", None)),
                "category": _key(getattr(row, "category", None)),
            }
    # Index once: rows of each forecast SKU in one stacked matrix, and the rows
    # behind every (level, value) group. Every target in the same group gets
    # the same estimate, so each group is computed once, not once per target.
    forecast_ids = list(forecasts)
    p10_all = np.stack([forecasts[s][0] for s in forecast_ids])
    p50_all = np.stack([forecasts[s][1] for s in forecast_ids])
    p90_all = np.stack([forecasts[s][2] for s in forecast_ids])
    members: dict[tuple[str, str], list[int]] = {}
    for row, sku in enumerate(forecast_ids):
        for level in _SCOPES:
            value = groups.get(sku, {}).get(level)
            if value is not None:
                members.setdefault((level, value), []).append(row)
    catalogue = list(range(len(forecast_ids)))
    cache: dict[tuple[str, str | None], ComparableEstimate] = {}

    def _estimate(scope: str, rows: list[int]) -> ComparableEstimate:
        mid = np.median(p50_all[rows], axis=0)
        return ComparableEstimate(
            p10=np.minimum(np.quantile(p10_all[rows], 0.1, axis=0), mid),
            p50=mid,
            p90=np.maximum(np.quantile(p90_all[rows], 0.9, axis=0), mid),
            peer_scope=scope,
            peer_count=len(rows),
        )

    out: dict[str, ComparableEstimate] = {}
    for target in targets:
        mine = groups.get(target, {})
        key: tuple[str, str | None] = ("catalogue", None)
        for level in _SCOPES:
            value = mine.get(level)
            if value is not None and len(members.get((level, value), ())) >= min_peers:
                key = (level, value)
                break
        if key not in cache:
            rows = catalogue if key[0] == "catalogue" else members[key]  # type: ignore[index]
            cache[key] = _estimate(key[0], rows)
        out[target] = cache[key]
    return out
