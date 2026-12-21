"""Run the frozen rolling-origin evaluation and write a scorecard.

From backend/ml:
    python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation \
        --models last_value,ma4,ma13,seasonal_naive,chronos --out <dir>

``--split test`` is for the baseline scorecard and the final report only; each
use is logged. Tune on ``validation``.
"""
from __future__ import annotations

import argparse
import json
import platform
import subprocess
import sys
import time
from dataclasses import asdict
from datetime import UTC, datetime
from importlib.metadata import PackageNotFoundError, distribution, version
from pathlib import Path

import numpy as np
import pandas as pd

from benchmarks.harness.inventory import InventoryScenario, score_inventory
from benchmarks.harness.metrics import KEYS, fva, mase_scale, score
from benchmarks.harness.models import TIMESTRAL_CHECKPOINTS, Adapter, build
from benchmarks.harness.protocol import (
    HORIZON_BUCKETS,
    bucket_of,
    long_origins,
    make_fold,
    short_origins,
)
from benchmarks.harness.segments import classify

SEGMENTS = ("velocity", "sb_class", "history")
AUDIT_DIR = Path(__file__).resolve().parents[4] / "docs" / "audit" / "2026-11-16-fable"


def _checked(forecast: pd.DataFrame, expected: pd.DataFrame, name: str) -> pd.DataFrame:
    """A forecast must cover exactly the fold's SKU-weeks with sane values."""
    key = ["unique_id", "ds"]
    forecast = forecast.assign(unique_id=forecast["unique_id"].astype(str), ds=pd.to_datetime(forecast["ds"]))
    want = set(map(tuple, expected[key].to_numpy()))
    got = list(map(tuple, forecast[key].to_numpy()))
    if len(got) != len(set(got)) or set(got) != want:
        raise ValueError(f"{name}: forecast dates must match the fold's SKU-weeks exactly")
    columns = [c for c in ("p10", "p50", "p90") if c in forecast]
    values = forecast[columns].to_numpy(dtype=float)
    if not np.isfinite(values).all():
        raise ValueError(f"{name}: predictions must be finite")
    if (values < 0).any() or ({"p10", "p90"} <= set(columns) and (
            (forecast["p10"] > forecast["p50"]).any() or (forecast["p50"] > forecast["p90"]).any())):
        raise ValueError(f"{name}: quantile forecasts must be nonnegative and ordered p10 <= p50 <= p90")
    return forecast[key + columns]


def evaluate(panel: pd.DataFrame, adapters: dict[str, Adapter], origins, horizon: int, *,
             inventory_scenario: InventoryScenario | None = None) -> dict:
    actual_columns = ["unique_id", "ds", "y"]
    if inventory_scenario is not None:
        if horizon <= inventory_scenario.lead_time_weeks:
            raise ValueError("inventory forecast horizon must exceed lead time")
        actual_columns.append("observed")
    panel = panel.assign(unique_id=panel["unique_id"].astype(str), ds=pd.to_datetime(panel["ds"]))
    rows: dict[str, list[pd.DataFrame]] = {name: [] for name in adapters}
    omitted: dict[str, dict[str, int]] = {name: {} for name in adapters}
    failed: dict[str, str] = {}
    seconds: dict[str, float] = dict.fromkeys(adapters, 0.0)

    for cutoff in map(pd.Timestamp, origins):
        base = make_fold(panel, cutoff, horizon, 1)
        labels = classify(base.train)  # one labelling per origin, shared by every model
        scales = base.train.sort_values("ds").groupby("unique_id")["y"].apply(
            lambda y: mase_scale(y.to_numpy(dtype=float))[0])
        for name, adapter in adapters.items():
            if name in failed:
                continue
            fold = make_fold(panel, cutoff, horizon, adapter.min_history)
            for reason in fold.omitted.values():
                omitted[name][reason] = omitted[name].get(reason, 0) + 1
            if fold.train.empty:
                continue
            started = time.perf_counter()
            try:
                forecast = adapter.predict(fold.train, horizon)
            except Exception as exc:  # a model that cannot run is a finding, not a crash
                failed[name] = f"{type(exc).__name__}: {exc}"
                continue
            seconds[name] += time.perf_counter() - started
            expected = fold.test[fold.test["unique_id"].isin(fold.train["unique_id"].unique())]
            scored = expected[actual_columns].merge(
                _checked(forecast, expected, name), on=["unique_id", "ds"], validate="one_to_one")
            scored["origin"] = cutoff
            scored["h"] = ((scored["ds"] - cutoff).dt.days // 7 + 1).astype(int)
            scored["scale"] = scored["unique_id"].map(scales).astype(float)
            for segment in SEGMENTS:
                scored[segment] = scored["unique_id"].map(labels[segment])
            rows[name].append(scored)

    frames = {name: pd.concat(parts, ignore_index=True) for name, parts in rows.items()
              if name not in failed and parts}
    shared_keys = None
    for frame in frames.values():
        keys = frame[KEYS].drop_duplicates()
        shared_keys = keys if shared_keys is None else shared_keys.merge(keys, on=KEYS)
    shared = {name: frame.merge(shared_keys, on=KEYS) for name, frame in frames.items()}

    models: dict[str, dict] = {}
    for name in adapters:
        if name in failed:
            models[name] = {"status": "failed", "error": failed[name]}
            continue
        if name not in frames:
            models[name] = {"status": "no_eligible_series", "omitted": omitted[name]}
            continue
        mine = shared[name]
        models[name] = {
            "status": "ok",
            "note": adapters[name].note,
            "seconds": round(seconds[name], 1),
            "full": score(frames[name]),
            "shared": score(mine),
            "fva_vs_seasonal_naive": fva(mine, shared["seasonal_naive"]) if "seasonal_naive" in shared else None,
            "by_horizon": {bucket: score(mine[mine["h"].map(bucket_of) == bucket])
                           for bucket in HORIZON_BUCKETS if (mine["h"].map(bucket_of) == bucket).any()},
            "by_segment": {segment: {str(label): score(group) for label, group in mine.groupby(segment)}
                           for segment in SEGMENTS},
            "omitted": omitted[name],
        }
        if inventory_scenario is not None:
            models[name]["inventory"] = score_inventory(mine, inventory_scenario, horizon)
    result = {"models": models, "shared_points": 0 if shared_keys is None else int(len(shared_keys)),
              "origins": [str(pd.Timestamp(c).date()) for c in origins], "horizon": horizon}
    if inventory_scenario is not None:
        result["inventory_scenario"] = asdict(inventory_scenario)
    return result


# ── reporting ────────────────────────────────────────────────────────────────

def _fmt(value, digits=1) -> str:
    return "—" if value is None else f"{value:.{digits}f}"


def _table(models: dict, which: str) -> list[str]:
    columns = ["Model", "WAPE %", "MASE", "Bias %", "Pinball P10", "Pinball P50", "Pinball P90",
               "80% band holds %", "At or below P90 %", "Band width %", "FVA vs seasonal naive", "Series", "Points"]
    lines = ["| " + " | ".join(columns) + " |", "|" + " --- |" * len(columns)]
    for name, m in models.items():
        if m["status"] != "ok":
            lines.append(f"| {name} | {m['status']}: {m.get('error', '')} |" + " |" * (len(columns) - 2))
            continue
        s = m[which]
        lines.append(f"| {name} | {_fmt(s['wape'])} | {_fmt(s['mase'], 3)} | {_fmt(s['bias_pct'])} | "
                     f"{_fmt(s['pinball_p10'], 2)} | {_fmt(s['pinball_p50'], 2)} | {_fmt(s['pinball_p90'], 2)} | "
                     f"{_fmt(s['coverage_p10_p90'])} | {_fmt(s['at_or_below_p90_pct'])} | {_fmt(s['width_pct'])} | "
                     f"{_fmt(m['fva_vs_seasonal_naive'])} | {s['series']} | {s['points']} |")
    return lines


def _breakdown(models: dict, title: str, pick) -> list[str]:
    ok = {n: m for n, m in models.items() if m["status"] == "ok"}
    labels = sorted({label for m in ok.values() for label in pick(m)}, key=lambda x: list(HORIZON_BUCKETS).index(x) if x in HORIZON_BUCKETS else x)
    if not ok or not labels:
        return []
    lines = ["", f"### {title} (WAPE % / 80% band holds %, shared SKU-weeks)", "",
             "| Model | " + " | ".join(labels) + " |", "| --- |" + " --- |" * len(labels)]
    for name, m in ok.items():
        cells = [f"{_fmt(pick(m)[label]['wape'])} / {_fmt(pick(m)[label]['coverage_p10_p90'])}" if label in pick(m) else "—" for label in labels]
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    points = [str(next(pick(m)[label]["points"] for m in ok.values() if label in pick(m))) for label in labels]
    lines.append("| *points* | " + " | ".join(points) + " |")
    return lines


def _inventory_table(models: dict, scenario: dict) -> list[str]:
    lines = ["", "## Simulated replenishment costs on observed sales", "",
             f"Lead time {scenario['lead_time_weeks']} week(s), opening stock {scenario['opening_stock']:g} units per SKU, "
             f"holding cost {scenario['holding_cost']:g} per unit-week, stockout cost {scenario['stockout_cost']:g} per missed unit.",
             "", "The weekly order target uses P50 until delivery and P90 for the delivery week. "
             "Each SKU-origin starts with an empty pipeline. Overlapping origins are independent scenarios. "
             "Costs use the supplied scenario units. Observed sales can understate demand during historical stockouts.", "",
             "| Model | SKU-origin windows | Excluded windows | Lost units | Fill rate % | Holding cost | Stockout cost | Total cost | Cost per SKU-week |",
             "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for name, model in models.items():
        inventory = model.get("inventory")
        if inventory is None:
            continue
        if inventory["status"] != "ok":
            status = {"requires_p90": "Needs a P90 forecast",
                      "no_complete_observed_windows": "No complete observed windows"}[inventory["status"]]
            lines.append(f"| {name} | {status} | {inventory.get('excluded_windows', '—')} | | | | | | |")
            continue
        values = [str(inventory[key]) for key in ("sku_origin_windows", "excluded_windows")]
        values += [_fmt(inventory[key], 2) for key in ("lost_units", "fill_rate_pct", "holding_cost", "stockout_cost",
                                                      "total_cost", "cost_per_sku_week")]
        lines.append("| " + " | ".join([name, *values]) + " |")
    return lines


def render(result: dict) -> str:
    p = result["provenance"]
    lines = [f"# {p['dataset']} — {p['protocol']} protocol, {p['split']} split", "",
             f"Horizon {result['horizon']} weeks. Origins: {', '.join(result['origins'])}.",
             f"Dataset: {p['dataset_lock']['series']} series, {p['dataset_lock']['weeks']} weeks, sha256 `{p['dataset_lock']['sha256'][:12]}`. {p['dataset_lock']['note']}",
             f"Code: `{p['git_sha'][:10]}`{' (uncommitted changes present)' if p['git_dirty'] else ''}.", "",
             f"Command: `{p['command']}`", "",
             f"## Same SKU-weeks for every model ({result['shared_points']} points)", ""]
    lines += _table(result["models"], "shared")
    lines += ["", "## Each model on everything it could forecast", ""]
    lines += _table(result["models"], "full")
    if "inventory_scenario" in result:
        lines += _inventory_table(result["models"], result["inventory_scenario"])
    lines += _breakdown(result["models"], "By weeks ahead", lambda m: m["by_horizon"])
    for segment in SEGMENTS:
        lines += _breakdown(result["models"], f"By {segment}", lambda m, s=segment: m["by_segment"][s])
    notes = [f"- `{n}`: {m['note']} ({m['seconds']}s)" for n, m in result["models"].items() if m["status"] == "ok"]
    omitted = [f"- `{n}` left out {m['omitted']} (series × origins)" for n, m in result["models"].items() if m.get("omitted")]
    lines += ["", "## Notes", "", *notes, *omitted,
              "- MASE uses each origin's training scale (lag 52 with 104+ weeks, otherwise lag 1). "
              "Errors with undefined scale are excluded before averaging by SKU.",
              "- Point-only baselines have no band, so band columns are empty."]
    return "\n".join(lines) + "\n"


def _provenance(args, lock_entry: dict, settings, model_names: set[str]) -> dict:
    def git(*cmd: str) -> str:
        # Call sites pass only fixed Git provenance commands.
        return subprocess.run(["git", *cmd], capture_output=True, text=True, check=False).stdout.strip()  # noqa: S603, S607

    versions = {}
    for package in ("numpy", "pandas", "torch", "chronos-forecasting", "transformers", "timestral"):
        try:
            versions[package] = version(package)
        except PackageNotFoundError:
            versions[package] = None
    direct_url = distribution("timestral").read_text("direct_url.json") if versions["timestral"] else None
    return {
        "dataset": args.dataset, "protocol": args.protocol, "split": args.split, "dataset_lock": lock_entry,
        "git_sha": git("rev-parse", "HEAD"), "git_dirty": bool(git("status", "--porcelain", "--", "backend/ml", ":/backend/ml")),
        "command": "python -X utf8 -m benchmarks.harness.run " + " ".join(sys.argv[1:]),
        "python": platform.python_version(), "versions": versions,
        "chronos_repo": getattr(settings, "chronos_repo", None),
        "chronos_revision": getattr(settings, "chronos_revision", None),
        "timestral_source_revision": json.loads(direct_url or "{}").get("vcs_info", {}).get("commit_id"),
        "timestral_checkpoints": {name: {"repo": repo, "revision": revision}
                                  for name, (repo, revision) in TIMESTRAL_CHECKPOINTS.items() if name in model_names},
        "torch_num_threads": getattr(settings, "torch_num_threads", None),
        "seed": getattr(settings, "random_seed", None),
        "timestamp": datetime.now(UTC).isoformat(timespec="seconds"),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--protocol", choices=["short", "long"], default="short")
    parser.add_argument("--split", choices=["validation", "test"], default="validation")
    parser.add_argument("--models", required=True, help="comma-separated")
    parser.add_argument("--horizon", type=int, default=13)
    parser.add_argument("--step", type=int, default=4)
    parser.add_argument("--min-train", type=int, default=52)
    parser.add_argument("--n-test", type=int, default=3)
    parser.add_argument("--max-validation-origins", type=int, default=6,
                        help="most recent validation origins to run")
    parser.add_argument("--holding-cost", type=float, help="scenario cost per unit of end-of-week stock")
    parser.add_argument("--stockout-cost", type=float, help="scenario cost per unit of unmet sales")
    parser.add_argument("--lead-time-weeks", type=int, help="scenario lead time (default: 1 week)")
    parser.add_argument("--opening-stock", type=float, help="scenario opening stock per SKU-origin (default: 0)")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    inventory_scenario = None
    if any(value is not None for value in (args.holding_cost, args.stockout_cost, args.lead_time_weeks, args.opening_stock)):
        if args.holding_cost is None or args.stockout_cost is None:
            parser.error("inventory replay requires both --holding-cost and --stockout-cost")
        try:
            inventory_scenario = InventoryScenario(
                holding_cost=args.holding_cost, stockout_cost=args.stockout_cost,
                lead_time_weeks=1 if args.lead_time_weeks is None else args.lead_time_weeks,
                opening_stock=0.0 if args.opening_stock is None else args.opening_stock,
            )
        except ValueError as exc:
            parser.error(str(exc))
        if args.horizon <= inventory_scenario.lead_time_weeks:
            parser.error("inventory forecast horizon must exceed lead time")

    from benchmarks.harness.datasets import load

    panel, _static, lock_entry = load(args.dataset)
    names = [n.strip() for n in args.models.split(",") if n.strip()]
    model_names = {part.split(":")[-1] for name in names for part in name.split("+")}
    settings = None
    if model_names & {"chronos", "chronos2", "chronos2_cross", *TIMESTRAL_CHECKPOINTS}:
        import torch

        from sanket_ml.config import get_ml_settings

        settings = get_ml_settings()
        torch.set_num_threads(settings.torch_num_threads)
    adapters = build(names, settings)

    if args.protocol == "short":
        split = short_origins(panel, horizon=args.horizon, step=args.step, n_test=args.n_test, min_train=args.min_train)
        origins = split["test"] if args.split == "test" else split["validation"][-args.max_validation_origins:]
    else:
        origins = long_origins(panel, horizon=args.horizon, min_train=args.min_train)
        if not origins:
            raise SystemExit(f"not enough history for a {args.horizon}-week origin")

    result = evaluate(panel, adapters, origins, args.horizon, inventory_scenario=inventory_scenario)
    result["provenance"] = _provenance(args, lock_entry, settings, model_names)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "results.json").write_text(json.dumps(result, indent=2, allow_nan=False), encoding="utf-8")
    (args.out / "scorecard.md").write_text(render(result), encoding="utf-8")
    if args.split == "test" and args.protocol == "short":
        AUDIT_DIR.mkdir(parents=True, exist_ok=True)
        with (AUDIT_DIR / "test_runs.log").open("a", encoding="utf-8") as log:
            log.write(f"{result['provenance']['timestamp']} {result['provenance']['git_sha'][:10]} {result['provenance']['command']}\n")
    for name, m in result["models"].items():
        s = m.get("shared", {})
        print(f"{name:22s} {m['status']:8s} wape={_fmt(s.get('wape'))} cover={_fmt(s.get('coverage_p10_p90'))} {m.get('error', '')}")


if __name__ == "__main__":
    main()
