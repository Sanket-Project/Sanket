"""Print one SKU's forecast next to what actually sold, for a plain-language example.

From backend/ml:
    python -X utf8 -m benchmarks.harness.example --dataset swecha-demo --models chronos,chronos2_cross

Uses the first test origin of the short protocol and the SKU whose error for
the first model is the median of all SKUs, so the example is typical, not
cherry-picked. Prints the whole-dataset accuracy (100 - WAPE) at that origin
for each model so the example can be read against it.
"""
from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

from benchmarks.harness.datasets import load
from benchmarks.harness.models import FOUNDATION, build
from benchmarks.harness.protocol import make_fold, short_origins


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--models", required=True)
    parser.add_argument("--horizon", type=int, default=13)
    args = parser.parse_args()

    panel, _static, _lock = load(args.dataset)
    panel = panel.assign(unique_id=panel["unique_id"].astype(str), ds=pd.to_datetime(panel["ds"]))
    names = args.models.split(",")
    settings = None
    if any(n.split(":", 1)[-1] in {"chronos", *FOUNDATION} for n in names):
        from sanket_ml.config import get_ml_settings
        settings = get_ml_settings()
    adapters = build(names, settings)
    cutoff = short_origins(panel, horizon=args.horizon)["test"][0]
    fold = make_fold(panel, cutoff, args.horizon, 8)

    merged = None
    for name, adapter in adapters.items():
        fc = adapter.predict(fold.train, args.horizon).rename(
            columns={c: f"{name}:{c}" for c in ("p10", "p50", "p90")})
        merged = fold.test[["unique_id", "ds", "y"]].merge(fc, on=["unique_id", "ds"]) if merged is None \
            else merged.merge(fc, on=["unique_id", "ds"])
        err = (merged[f"{name}:p50"] - merged["y"]).abs().sum() / merged["y"].abs().sum() * 100
        print(f"{name}: accuracy at this origin = {100 - err:.1f} / 100 (WAPE {err:.1f}%)")

    totals = merged.groupby("ds").sum(numeric_only=True)
    for name in names:
        err = (totals[f"{name}:p50"] - totals["y"]).abs().sum() / totals["y"].sum() * 100
        print(f"{name}: accuracy of the weekly total across all SKUs = {100 - err:.1f} / 100")

    first = names[0]
    per_sku = merged.groupby("unique_id").apply(
        lambda g: (g[f"{first}:p50"] - g["y"]).abs().sum() / max(g["y"].abs().sum(), 1e-9), include_groups=False)
    sku = per_sku.sort_values().index[len(per_sku) // 2]
    rows = merged[merged["unique_id"] == sku].sort_values("ds")
    print(f"\nSKU {sku}, forecast made on {cutoff.date()} from sales before that week\n")
    header = "week        sold " + " ".join(f"| {n:>22}" for n in names)
    print(header)
    for _, r in rows.iterrows():
        cells = []
        for n in names:
            p50 = r[f"{n}:p50"]
            band = f"{r[f'{n}:p10']:.0f}-{r[f'{n}:p90']:.0f}" if f"{n}:p10" in r and not np.isnan(r[f"{n}:p10"]) else ""
            cells.append(f"| {p50:6.1f} ({band:>9})" + (" in" if band and r[f'{n}:p10'] <= r['y'] <= r[f'{n}:p90'] else "   "))
        print(f"{r['ds'].date()} {r['y']:5.0f} " + " ".join(cells))
    for n in names:
        sold, fc = rows["y"].sum(), rows[f"{n}:p50"].sum()
        print(f"{n}: 13-week total forecast {fc:.0f} vs sold {sold:.0f} ({(fc - sold) / sold * 100:+.1f}%)")


if __name__ == "__main__":
    main()
