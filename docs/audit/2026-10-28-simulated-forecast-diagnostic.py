"""Read-only diagnostic on user-confirmed simulated data. Never a release gate."""
from __future__ import annotations

import hashlib
import json
import time
from importlib.metadata import version
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from huggingface_hub.constants import HF_HUB_CACHE

from sanket_ml.config import MLSettings
from sanket_ml.inference.zero_shot import ZeroShotForecaster


def main():
    source = Path("C:/Users/admin/Desktop/Jahnavi Silks/sales_import_6_months_2026_corrected.csv")
    raw = pd.read_csv(source)
    sales = raw[raw.transaction_type.eq("Sale")].copy()
    dates = pd.to_datetime(sales.transaction_date, utc=True).dt.tz_localize(None)
    sales["ds"] = dates.dt.normalize() - pd.to_timedelta(dates.dt.dayofweek, unit="d")
    sales["y"] = pd.to_numeric(sales.quantity, errors="raise")
    if not np.isfinite(sales.y).all() or sales.y.lt(0).any():
        raise ValueError("Invalid gross sales quantities")
    weekly = sales.groupby(["sku_code", "ds"], as_index=False).y.sum()
    settings = MLSettings(chronos_repo="amazon/chronos-t5-small",
                          chronos_revision="a971ba21945c4f1796b17a91fe69214b5f4ad472",
                          hf_cache_dir=Path(HF_HUB_CACHE), device="cpu", random_seed=42,
                          zero_shot_num_samples=20)
    torch.set_num_threads(4)
    forecaster = ZeroShotForecaster(settings)
    report = {"provenance": "user_confirmed_simulated", "production_gate_passed": False,
              "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
              "rows": len(raw), "sale_rows": len(sales), "skus": int(sales.sku_code.nunique()),
              "calendar": "W-MON-UTC", "naive_timestamps_assumed_utc": True,
              "horizon_weeks": 2, "selection": "top 12 complete-history SKUs by training-only gross units",
              "seasonal_naive52": "unavailable: fewer than 52 weeks of training history",
              "num_samples": 20, "seed": 42, "model_repo": settings.chronos_repo,
              "model_revision": settings.chronos_revision,
              "versions": {n: version(n) for n in ("torch", "transformers", "chronos-forecasting", "numpy", "pandas")},
              "folds": []}
    for cutoff in pd.to_datetime(["2026-08-31", "2026-09-14", "2026-10-05"]):
        contexts, complete = {}, []
        train = weekly[weekly.ds.lt(cutoff)]
        for uid, group in train.groupby("sku_code"):
            group = group.sort_values("ds")
            expected = pd.date_range(group.ds.min(), cutoff-pd.Timedelta(weeks=1), freq="W-MON")
            if len(expected) >= 8 and set(expected) == set(group.ds):
                complete.append((uid, group.y.sum()))
        chosen = [uid for uid, _ in sorted(complete, key=lambda row: (-row[1], row[0]))[:12]]
        for uid in chosen:
            contexts[uid] = train[train.sku_code.eq(uid)].sort_values("ds").y.to_numpy(dtype=np.float32)
        if not contexts:
            raise ValueError("No SKU has confirmed complete training coverage")
        started = time.perf_counter()
        p10, p50, p90 = forecaster._chronos_predict(contexts, 2, 20)
        repeated = forecaster._chronos_predict(contexts, 2, 20)
        if not all(np.array_equal(a, b) for a, b in zip((p10, p50, p90), repeated)):
            raise RuntimeError("Real Chronos outputs were not reproducible")
        actual, models, low, high = [], {"chronos": [], "last_value": [], "moving_average4": []}, [], []
        omitted = 0
        for i, uid in enumerate(contexts):
            for step, ds in enumerate(pd.date_range(cutoff, periods=2, freq="W-MON")):
                truth = weekly[weekly.sku_code.eq(uid) & weekly.ds.eq(ds)]
                if truth.empty:
                    omitted += 1
                    continue
                actual.append(float(truth.y.iloc[0]))
                models["chronos"].append(float(p50[i, step]))
                models["last_value"].append(float(contexts[uid][-1]))
                models["moving_average4"].append(float(contexts[uid][-4:].mean()))
                low.append(p10[i, step]); high.append(p90[i, step])
        y = np.asarray(actual)
        metrics = {}
        for name, predictions in models.items():
            predicted = np.asarray(predictions)
            metrics[name] = {"n_obs": len(y), "wape_pct": float(np.abs(y-predicted).sum()/y.sum()*100) if y.sum() else None,
                             "bias_pct": float((predicted-y).sum()/y.sum()*100) if y.sum() else None}
        coverage = float(np.mean((y >= low) & (y <= high))) if len(y) else None
        report["folds"].append({"origin": cutoff.date().isoformat(), "complete_training_skus": len(complete),
                                "selected_skus": len(chosen), "unknown_test_weeks_excluded": omitted,
                                "metrics": metrics, "chronos_80pct_interval_coverage": coverage,
                                "repeat_identical": True, "two_inferences_seconds": time.perf_counter()-started})
    destination = Path("C:/Users/admin/Desktop/Prisma/docs/audit/2026-10-28-simulated-forecast-diagnostic.json")
    destination.write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
