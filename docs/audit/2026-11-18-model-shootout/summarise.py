"""Compare the shootout runs: same-points check, metrics, paired bootstrap, decision rule.

From backend/ml:
    ../../backend/ml/.venv/Scripts/python.exe -X utf8 ../../docs/audit/2026-11-18-model-shootout/summarise.py validation

Reads ``<split>/<dataset>/<model>/rows.parquet`` and ``results.json`` plus ``memory.json``
written by ``run_all.py``; writes ``<split>/summary.md`` and ``<split>/summary.json``.

Quantile loss (QL) is the mean pinball loss at P10 + P50 + P90 per SKU-week, in units.
Confidence intervals resample whole SKUs (all their origins and weeks) with replacement,
2,000 draws, seed 20261118, paired against the reference on identical SKU-weeks.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
REFERENCE = "chronos2_cross"
MODELS = ["chronos2_cross", "chronos2", "timestral_209m", "timestral_28m", "patchtst_fm_r2", "simons_297m"]
LABELS = {"chronos2_cross": "Chronos-2 (served, cross-learning)", "chronos2": "Chronos-2 (per-SKU)",
          "timestral_209m": "Timestral-209M", "timestral_28m": "Timestral-28M",
          "patchtst_fm_r2": "Granite PatchTST-FM-r2", "simons_297m": "Simons-297M"}
DATASETS = ["swecha-demo", "sample-ethnicwear", "m5-weekly", "synthetic-verticals"]
FROZEN = ["swecha-demo", "sample-ethnicwear", "m5-weekly"]  # the decision rule's datasets
KEYS = ["unique_id", "ds", "origin"]
DRAWS, SEED = 2000, 20261118


def _pinball(y, q, level):
    d = y - q
    return np.maximum(level * d, (level - 1) * d)


def _with_losses(rows: pd.DataFrame) -> pd.DataFrame:
    y = rows["y"].to_numpy(float)
    return rows.assign(
        abs_err=np.abs(rows["p50"].to_numpy(float) - y),
        err=rows["p50"].to_numpy(float) - y,
        ql=_pinball(y, rows["p10"].to_numpy(float), 0.1) + _pinball(y, rows["p50"].to_numpy(float), 0.5)
        + _pinball(y, rows["p90"].to_numpy(float), 0.9),
        inside=((y >= rows["p10"]) & (y <= rows["p90"])).astype(float),
    )


def _metrics(rows: pd.DataFrame) -> dict:
    total = rows["y"].sum()
    return {"wape": 100 * rows["abs_err"].sum() / total, "ql": rows["ql"].mean(),
            "coverage": 100 * rows["inside"].mean(), "bias": 100 * rows["err"].sum() / total,
            "points": len(rows), "series": rows["unique_id"].nunique()}


def _bootstrap(model: pd.DataFrame, ref: pd.DataFrame) -> dict:
    """95% CIs for WAPE difference (points) and QL ratio, resampling SKUs."""
    both = model[KEYS + ["abs_err", "ql", "y"]].merge(ref[KEYS + ["abs_err", "ql"]], on=KEYS,
                                                      suffixes=("", "_ref"), validate="one_to_one")
    per = both.groupby("unique_id")[["abs_err", "abs_err_ref", "ql", "ql_ref", "y"]].sum()
    n = len(per)
    weights = np.random.default_rng(SEED).multinomial(n, np.full(n, 1 / n), size=DRAWS)
    sums = weights @ per.to_numpy()
    d_wape = 100 * (sums[:, 0] - sums[:, 1]) / sums[:, 4]
    ql_ratio = sums[:, 2] / sums[:, 3]
    return {"d_wape_ci": [float(np.percentile(d_wape, 2.5)), float(np.percentile(d_wape, 97.5))],
            "ql_ratio_ci": [float(np.percentile(ql_ratio, 2.5)), float(np.percentile(ql_ratio, 97.5))],
            "ql_ratio": float(per["ql"].sum() / per["ql_ref"].sum()),
            "d_wape": float(100 * (per["abs_err"].sum() - per["abs_err_ref"].sum()) / per["y"].sum())}


def _load(split: str):
    memory = json.loads((HERE / split / "memory.json").read_text())
    data = {}
    for dataset in DATASETS:
        for model in MODELS:
            folder = HERE / split / dataset / model
            if not (folder / "rows.parquet").exists():
                continue
            result = json.loads((folder / "results.json").read_text())
            entry = result["models"][model]
            if entry["status"] != "ok":
                data[(dataset, model)] = {"status": entry["status"], "error": entry.get("error")}
                continue
            rows = pd.read_parquet(folder / "rows.parquet")
            data[(dataset, model)] = {
                "status": "ok", "rows": _with_losses(rows[rows["model"] == model]),
                "naive": _with_losses(rows[rows["model"] == "ma13"]), "seconds": entry["seconds"],
                "peak_gb": (memory.get(f"{dataset}/{model}") or {}).get("peak_wset_bytes", 0) / 1e9,
                "origins": result["origins"], "horizon": result["horizon"],
            }
    return data


def _segments(rows: pd.DataFrame, ref: pd.DataFrame, column: str) -> dict:
    out = {}
    for label, group in rows.groupby(column):
        base = ref[ref[column] == label]
        out[str(label)] = {"wape": _metrics(group)["wape"], "ref_wape": _metrics(base)["wape"],
                           "ql_ratio": group["ql"].sum() / base["ql"].sum(), "points": len(group)}
    return out


def main(split: str) -> None:
    data = _load(split)
    static = pd.read_parquet(HERE.parents[2] / "data" / "benchmarks" / "snapshots"
                             / "synthetic-verticals.static.parquet")
    summary, lines = {}, [f"# Shootout summary ({split} split)", ""]
    for dataset in DATASETS:
        ok = {m: data[(dataset, m)] for m in MODELS if data.get((dataset, m), {}).get("status") == "ok"}
        if REFERENCE not in ok:
            continue
        ref = ok[REFERENCE]
        ref_keys = set(map(tuple, ref["rows"][KEYS].astype(str).to_numpy()))
        naive = _metrics(ref["naive"].merge(ref["rows"][KEYS], on=KEYS))
        lines += [f"## {dataset}", "",
                  f"Origins {', '.join(ref['origins'])}; horizon {ref['horizon']} weeks; "
                  f"{naive['points']:,} SKU-weeks over {naive['series']:,} SKUs. "
                  f"13-week mean (naive) WAPE {naive['wape']:.1f}%.", "",
                  "| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % "
                  "| CPU s | × ref | Peak RAM GB |",
                  "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
        summary[dataset] = {"naive": naive, "models": {}}
        for model in MODELS:
            entry = data.get((dataset, model))
            if entry is None:
                continue
            if entry["status"] != "ok":
                lines.append(f"| {LABELS[model]} | {entry['status']}: {entry['error']} |||||||||")
                summary[dataset]["models"][model] = entry
                continue
            keys = set(map(tuple, entry["rows"][KEYS].astype(str).to_numpy()))
            if keys != ref_keys:
                raise SystemExit(f"{dataset}/{model} scored different SKU-weeks from the reference")
            m = _metrics(entry["rows"])
            boot = _bootstrap(entry["rows"], ref["rows"]) if model != REFERENCE else None
            ratio = entry["seconds"] / ref["seconds"] if ref["seconds"] else float("nan")
            m.update(seconds=entry["seconds"], time_ratio=ratio, peak_gb=entry["peak_gb"], bootstrap=boot,
                     sb_class=_segments(entry["rows"], ref["rows"], "sb_class"),
                     history=_segments(entry["rows"], ref["rows"], "history"))
            if dataset == "synthetic-verticals":
                verticals = static.set_index("unique_id")["vertical"]
                m["vertical"] = _segments(entry["rows"].assign(vertical=entry["rows"]["unique_id"].map(verticals)),
                                          ref["rows"].assign(vertical=ref["rows"]["unique_id"].map(verticals)),
                                          "vertical")
            summary[dataset]["models"][model] = m
            ql_cell = "—" if boot is None else f"{boot['ql_ratio']:.3f} ({boot['ql_ratio_ci'][0]:.3f}–{boot['ql_ratio_ci'][1]:.3f})"
            dw_cell = "—" if boot is None else f"{boot['d_wape']:+.2f} ({boot['d_wape_ci'][0]:+.2f} to {boot['d_wape_ci'][1]:+.2f})"
            lines.append(f"| {LABELS[model]} | {m['wape']:.2f} | {m['ql']:.3f} | {ql_cell} | {dw_cell} | "
                         f"{m['coverage']:.1f} | {m['bias']:+.1f} | {entry['seconds']:.1f} | {ratio:.2f} | "
                         f"{entry['peak_gb']:.2f} |")
        lines.append("")

    lines += _overall(summary)
    lines += _decision(summary)
    lines += _segment_tables(summary)
    out = HERE / split
    (out / "summary.json").write_text(json.dumps(summary, indent=2, default=float) + "\n", encoding="utf-8")
    (out / "summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


def _overall(summary: dict) -> list[str]:
    """Across every dataset: geometric-mean QL ratio, significant wins/losses, cost."""
    datasets = [d for d in DATASETS if d in summary]
    lines = [f"## Overall across {len(datasets)} datasets", "",
             "QL ratio is the geometric mean of per-dataset ratios to the served Chronos-2. A significant "
             "win or loss is a dataset whose 95% CI for the QL ratio excludes 1.", "",
             "| Model | Geo-mean QL ratio | Significant QL wins / losses | Median CPU × ref | Max peak RAM GB |",
             "|---|---:|---:|---:|---:|"]
    for model in MODELS:
        rows = [summary[d]["models"].get(model) for d in datasets]
        if any(r is None or "wape" not in r for r in rows):
            lines.append(f"| {LABELS[model]} | incomplete | | | |")
            continue
        boots = [r["bootstrap"] for r in rows if r.get("bootstrap")]
        ratio = float(np.exp(np.mean([np.log(b["ql_ratio"]) for b in boots]))) if boots else 1.0
        wins = sum(b["ql_ratio_ci"][1] < 1 for b in boots)
        losses = sum(b["ql_ratio_ci"][0] > 1 for b in boots)
        lines.append(f"| {LABELS[model]} | {ratio:.3f} | {wins} / {losses} | "
                     f"{np.median([r['time_ratio'] for r in rows]):.2f} | {max(r['peak_gb'] for r in rows):.2f} |")
    return lines + [""]


def _decision(summary: dict) -> list[str]:
    """The pre-registered rule from docs/audit/2026-11-18-model-upgrade/candidates.md."""
    lines = ["## Decision rule (frozen datasets: " + ", ".join(FROZEN) + ")", "",
             "Replace the served Chronos-2 only if a challenger has lower QL on at least two datasets, "
             "WAPE at most 0.5 points higher on each, 75–90% P10–P90 coverage on each, and at most 2× "
             "its CPU time on each. A tie keeps Chronos-2.", "",
             "| Challenger | QL wins | WAPE ≤ +0.5 on each | Coverage 75–90 on each | CPU ≤ 2× on each | Passes |",
             "|---|---:|---|---|---|---|"]
    for model in MODELS[1:]:
        rows = [summary[d]["models"].get(model) for d in FROZEN if d in summary]
        if len(rows) < len(FROZEN) or any(r is None or "wape" not in r for r in rows):
            lines.append(f"| {LABELS[model]} | incomplete | | | | no |")
            continue
        refs = [summary[d]["models"][REFERENCE] for d in FROZEN]
        wins = sum(r["ql"] < f["ql"] for r, f in zip(rows, refs))
        wape_ok = all(r["wape"] - f["wape"] <= 0.5 for r, f in zip(rows, refs))
        cover_ok = all(75 <= r["coverage"] <= 90 for r in rows)
        time_ok = all(r["time_ratio"] <= 2 for r in rows)
        passes = wins >= 2 and wape_ok and cover_ok and time_ok
        yes = lambda b: "yes" if b else "**no**"  # noqa: E731
        lines.append(f"| {LABELS[model]} | {wins} of {len(FROZEN)} | {yes(wape_ok)} | {yes(cover_ok)} | "
                     f"{yes(time_ok)} | {'**yes**' if passes else 'no'} |")
    return lines + [""]


def _segment_tables(summary: dict) -> list[str]:
    lines = []
    for dataset, column, title in [("synthetic-verticals", "vertical", "Synthetic panel by vertical"),
                                   ("synthetic-verticals", "sb_class", "Synthetic panel by demand class"),
                                   ("m5-weekly", "sb_class", "M5 by demand class"),
                                   ("synthetic-verticals", "history", "Synthetic panel by history length")]:
        models = summary.get(dataset, {}).get("models", {})
        if REFERENCE not in models or column not in models[REFERENCE]:
            continue
        labels = list(models[REFERENCE][column])
        lines += [f"## {title} (WAPE %; QL ratio vs served Chronos-2 in brackets)", "",
                  "| Model | " + " | ".join(labels) + " |", "|---|" + "---:|" * len(labels)]
        for model, m in models.items():
            if column not in m:
                continue
            cells = [f"{m[column][label]['wape']:.1f} ({m[column][label]['ql_ratio']:.2f})"
                     if label in m[column] else "—" for label in labels]
            lines.append(f"| {LABELS[model]} | " + " | ".join(cells) + " |")
        lines.append("")
    return lines


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "validation")
