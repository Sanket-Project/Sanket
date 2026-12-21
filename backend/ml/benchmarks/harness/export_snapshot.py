"""Export one workspace's sales as a frozen snapshot. Read-only.

Run from backend/ml:
    python -X utf8 -m benchmarks.harness.export_snapshot \
        --tenant-id <uuid> --industry fashion --name swecha-demo

Reads through the production ``HistoricalSalesLoader`` (app role, RLS on), so
the snapshot is exactly the weekly panel the forecast service would build.
Database ids are replaced by SKU codes; the parquet stays out of git.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from datetime import date

import pandas as pd

from benchmarks.harness.datasets import write_snapshot


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tenant-id", required=True)
    parser.add_argument("--industry", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--end", type=date.fromisoformat, default=None,
                        help="Exclusive Monday cutoff; default is the current week start")
    parser.add_argument("--note", default="")
    args = parser.parse_args()

    from sanket_ml.data.loader import HistoricalSalesLoader

    loader = HistoricalSalesLoader()
    panel = loader.load(args.tenant_id, args.industry, min_observations=1, end=args.end).data
    if panel.empty:
        raise SystemExit("No sales found for that tenant and industry")
    meta = loader.load_skus_metadata(args.tenant_id, args.industry)
    codes = dict(zip(meta["unique_id"].astype(str), meta["sku_code"].astype(str)))
    if len(set(codes.values())) != len(codes):
        raise SystemExit("SKU codes are not unique; cannot use them as series ids")

    def label(uid: str) -> str:
        return codes.get(uid) or "inactive-" + hashlib.sha256(uid.encode()).hexdigest()[:10]

    panel = panel.assign(unique_id=panel["unique_id"].astype(str).map(label))
    static = pd.DataFrame({
        "unique_id": meta["unique_id"].astype(str).map(label),
        "category": meta["category"], "subcategory": meta["subcategory"],
        "unit_price": pd.to_numeric(meta["unit_price"], errors="coerce"),
    })
    entry = write_snapshot(args.name, panel, static,
                           note=args.note or f"tenant export, industry={args.industry}")
    print(json.dumps({args.name: entry}, indent=2))


if __name__ == "__main__":
    main()
