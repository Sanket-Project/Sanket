"""Build and evaluate a tenant hybrid. Publishing requires RLS-scoped database history."""
from __future__ import annotations

import argparse
import hashlib
import json
from datetime import date
from pathlib import Path
from uuid import UUID

import pandas as pd

from sanket_ml.config import get_ml_settings
from sanket_ml.data.calendar import current_week_start
from sanket_ml.data.loader import HistoricalSalesLoader
from sanket_ml.inference.tenant_artifact import INDUSTRIES, publish_tenant_hybrid
from sanket_ml.models.foundation.timestral import TIMESTRAL_CHECKPOINTS
from sanket_ml.optimization.inventory_replay import InventoryScenario
from sanket_ml.training.tenant_pipeline import DEFAULT_MODELS, NATIVE, build_tenant_hybrid


def _csv(path: Path | None, required: set[str]) -> pd.DataFrame | None:
    if path is None:
        return None
    rows = pd.read_csv(path, dtype=dict.fromkeys(("unique_id", "region", "event"), str))
    missing = required - set(rows.columns)
    if missing:
        raise ValueError(f"{path.name} needs: {', '.join(sorted(missing))}")
    for column in required.intersection({"ds", "date", "known_at"}):
        dates = pd.to_datetime(rows[column], errors="raise", utc=True)
        if dates.isna().any():
            raise ValueError(f"{path.name} needs a date on every {column} row")
        if column == "ds" and ((dates.dt.dayofweek != 0) | (dates != dates.dt.normalize())).any():
            raise ValueError("Planned target weeks must be Mondays at 00:00 UTC")
        rows[column] = dates
    bounds = {"discount_depth": (0, 1), "planned_price": (0, float("inf")),
              "store_tier": (1, float("inf")), "lead_time_days": (1, float("inf"))}
    for column, (low, high) in bounds.items():
        if column in rows:
            values = pd.to_numeric(rows[column], errors="raise")
            if not values.dropna().between(low, high, inclusive="both").all() or values.isin([float("inf")]).any():
                raise ValueError(f"{path.name} contains out-of-range {column} values")
            rows[column] = values
    return rows


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--tenant-id", type=UUID, help="read this workspace through the RLS-scoped loader")
    source.add_argument("--panel", type=Path, help="local parquet for offline evaluation only")
    parser.add_argument("--industry", choices=INDUSTRIES)
    parser.add_argument("--through", type=date.fromisoformat, help="exclusive Monday cutoff for the history")
    parser.add_argument("--plans", type=Path, help="weekly plans with unique_id, ds, known_at and planning covariates")
    parser.add_argument("--events", type=Path, help="publication-dated regional festival and wedding-season calendar")
    parser.add_argument("--timestral", action="store_true", help="include both pinned Timestral checkpoints")
    parser.add_argument("--horizon", type=int, choices=range(2, 27), default=13, metavar="2–26")
    parser.add_argument("--holding-cost", type=float, default=1)
    parser.add_argument("--stockout-cost", type=float, default=9)
    parser.add_argument("--sample-skus", type=int, help="deterministic SKU sample for an offline panel")
    parser.add_argument("--report", required=True, type=Path)
    parser.add_argument("--publish", action="store_true", help="write a signed candidate without activating it")
    args = parser.parse_args(argv)
    if args.publish and args.tenant_id is None:
        parser.error("Publishing requires a tenant database source")
    if args.tenant_id is not None and not args.industry:
        parser.error("A tenant database source requires --industry")
    if args.through and (args.through.weekday() or args.through > current_week_start()):
        parser.error("--through must be a Monday on or before the current week")
    if args.sample_skus is not None and (not args.panel or args.sample_skus < 1):
        parser.error("--sample-skus requires a positive sample size with --panel")

    import torch

    settings = get_ml_settings()
    torch.set_num_threads(settings.torch_num_threads)
    input_digest = None
    try:
        if args.panel is not None:
            panel = pd.read_parquet(args.panel)
            with args.panel.open("rb") as source_file:
                input_digest = hashlib.file_digest(source_file, "sha256").hexdigest()
            if args.through:
                panel = panel.loc[pd.to_datetime(panel["ds"]) < pd.Timestamp(args.through)]
            if args.sample_skus:
                ids = sorted(panel["unique_id"].astype(str).unique(), key=lambda uid: hashlib.sha256(uid.encode()).hexdigest())
                panel = panel[panel["unique_id"].astype(str).isin(ids[:args.sample_skus])]
        else:
            panel = HistoricalSalesLoader(settings).load(args.tenant_id, args.industry, end=args.through, min_observations=1).data
        scenario = InventoryScenario(holding_cost=args.holding_cost, stockout_cost=args.stockout_cost)
        models = DEFAULT_MODELS if args.timestral or settings.tenant_hybrid_timestral_enabled else (NATIVE,)
        plans = _csv(args.plans, {"unique_id", "ds", "known_at"})
        events = _csv(args.events, {"date", "known_at", "region", "event"})
        artifact = build_tenant_hybrid(panel, settings, horizon=args.horizon, plans=plans, events=events,
                                       models=models, scenario=scenario)
    except (ValueError, OSError, KeyError) as exc:
        parser.error(str(exc))

    result = {
        "panel_sha256": input_digest, "sku_count": int(panel["unique_id"].nunique()),
        "trained_through": artifact.trained_through.isoformat(), "horizon_weeks": artifact.horizon,
        "cost_scenario": {"holding_per_unit_week": args.holding_cost, "stockout_per_unit": args.stockout_cost,
                          "lead_time_weeks": 1, "opening_stock": 0},
        "checkpoints": {NATIVE: settings.chronos_revision} | {
            name: TIMESTRAL_CHECKPOINTS[name][1] for name in models if name in TIMESTRAL_CHECKPOINTS
        },
        "point_in_time_plans": plans is not None, "published_events": events is not None,
        "routes": [{"tier": tier, "category": category, "model": model}
                   for (tier, category), model in sorted(artifact.routes.items())],
        "promotable": artifact.fit.promotable, "evaluation": artifact.fit.metrics,
    }
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    if args.publish:
        try:
            path = publish_tenant_hybrid(settings, args.tenant_id, args.industry, artifact)
        except ValueError as exc:
            parser.exit(1, f"{exc}. Evaluation report: {args.report}\n")
        print(f"Published signed candidate {path}")
    print(f"Evaluation report: {args.report}")


if __name__ == "__main__":
    main()
