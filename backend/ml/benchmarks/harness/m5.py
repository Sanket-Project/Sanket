"""M5 (Walmart) daily sales -> a Monday-week panel snapshot with price and events.

Run from backend/ml:
    python -X utf8 -m benchmarks.harness.m5 --zip ../../data/benchmarks/m5/m5.zip --n 2000 --name m5-weekly

A public retail benchmark, used so changes are not tuned to one small workspace.
It is US grocery, household and hobby retail: it says nothing about Indian festivals.
"""
from __future__ import annotations

import argparse
import json
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from benchmarks.harness.datasets import write_snapshot
from benchmarks.harness.segments import classify

SEED = 25102026
CLASSES = ("smooth", "erratic", "intermittent", "lumpy")


def _monday(dates: pd.Series) -> pd.Series:
    dates = pd.to_datetime(dates)
    return dates.dt.normalize() - pd.to_timedelta(dates.dt.dayofweek, unit="d")


def to_weekly(daily: pd.DataFrame) -> pd.DataFrame:
    """Sum days into Monday weeks; drop a first or last week that is not complete."""
    d = daily.copy()
    d["date"] = pd.to_datetime(d["date"])
    d["ds"] = _monday(d["date"])
    days_per_week = d.groupby("ds")["date"].nunique()
    d = d[d["ds"].isin(days_per_week[days_per_week == 7].index)]
    agg: dict = {"y": ("y", "sum")}
    if "sell_price" in d:
        agg["sell_price"] = ("sell_price", "mean")
    for flag in ("event", "snap"):
        if flag in d:
            agg[flag] = (flag, "max")
    weekly = d.groupby(["unique_id", "ds"], as_index=False, sort=True).agg(**agg)
    weekly["y"] = weekly["y"].astype(float)
    weekly["observed"] = 1
    return weekly


def sample_ids(weekly: pd.DataFrame, n: int, seed: int = SEED) -> list[str]:
    """Seeded sample with equal shares of the four Syntetos-Boylan classes.

    Classes are judged on each series' first 104 weeks. A class with fewer
    series than its share contributes all of them; the shortfall is filled
    from the remaining series that have any demand.
    """
    head = weekly.sort_values("ds").groupby("unique_id").head(104)
    labels = classify(head)["sb_class"]
    rng = np.random.default_rng(seed)
    chosen: list[str] = []
    share = n // len(CLASSES)
    for name in CLASSES:
        ids = sorted(labels.index[labels == name])
        take = min(share, len(ids))
        if take:
            chosen += [str(x) for x in rng.choice(ids, size=take, replace=False)]
    rest = sorted(set(labels.index[labels != "no_demand"]) - set(chosen))
    need = min(n - len(chosen), len(rest))
    if need > 0:
        chosen += [str(x) for x in rng.choice(rest, size=need, replace=False)]
    return sorted(chosen)


def _member(names: list[str], suffix: str) -> str:
    for name in names:
        if name.endswith(suffix):
            return name
    raise SystemExit(f"M5 archive has no {suffix}; found {names}")


def build(zip_path: Path, n: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    with zipfile.ZipFile(zip_path) as archive:
        names = archive.namelist()
        with archive.open(_member(names, "calendar.csv")) as f:
            calendar = pd.read_csv(f, parse_dates=["date"])
        with archive.open(_member(names, "sales_train_evaluation.csv")) as f:
            sales = pd.read_csv(f)
        with archive.open(_member(names, "sell_prices.csv")) as f:
            prices = pd.read_csv(f)

    day_cols = [c for c in sales.columns if c.startswith("d_")]
    # This mirror's calendar has no "d" key: row k is day d_(k+1).
    if day_cols != [f"d_{i}" for i in range(1, len(day_cols) + 1)] or len(calendar) < len(day_cols):
        raise SystemExit("M5 day columns are not the contiguous d_1..d_N the calendar rows describe")
    calendar = calendar.iloc[:len(day_cols)].reset_index(drop=True)
    calendar["ds"] = _monday(calendar["date"])
    by_week = calendar.reset_index(names="pos").groupby("ds")["pos"].agg(["min", "count"])
    full_weeks = by_week[by_week["count"] == 7]
    weeks = pd.DatetimeIndex(full_weeks.index)
    matrix = sales[day_cols].to_numpy(dtype=np.int32)
    weekly_matrix = np.stack([matrix[:, i:i + 7].sum(axis=1) for i in full_weeks["min"]], axis=1)

    # Every series from its first sale onward, as the production loader does.
    ids = (sales["item_id"] + "_" + sales["store_id"]).to_numpy()
    started = np.cumsum(weekly_matrix > 0, axis=1) > 0
    row, col = np.nonzero(started)
    weekly_all = pd.DataFrame({"unique_id": ids[row], "ds": weeks[col],
                               "y": weekly_matrix[row, col].astype(float), "observed": 1})
    keep = sample_ids(weekly_all, n)
    panel = weekly_all[weekly_all["unique_id"].isin(keep)].copy()

    info = sales.assign(unique_id=ids).set_index("unique_id").loc[
        keep, ["item_id", "dept_id", "cat_id", "store_id", "state_id"]]
    # Weekly covariates: shelf price, any calendar event, any SNAP day in the store's state.
    calendar["event"] = calendar["event_name_1"].notna().astype(int)
    events = calendar.groupby("ds")["event"].max()
    # Walmart weeks start on Saturday; each maps to the Monday week holding five of its days.
    walmart_week_start = calendar.groupby("wm_yr_wk")["date"].min()
    p = prices.merge(info.reset_index()[["unique_id", "item_id", "store_id"]], on=["item_id", "store_id"])
    p["ds"] = _monday(p["wm_yr_wk"].map(walmart_week_start) + pd.Timedelta(days=2))
    p = p.groupby(["unique_id", "ds"], as_index=False)["sell_price"].mean()
    panel = panel.merge(p, on=["unique_id", "ds"], how="left")
    panel["event"] = panel["ds"].map(events).fillna(0).astype(int)
    state = panel["unique_id"].map(info["state_id"])
    panel["snap"] = 0
    for name in ("CA", "TX", "WI"):
        weekly_snap = calendar.groupby("ds")[f"snap_{name}"].max()
        mask = (state == name).to_numpy()
        panel.loc[mask, "snap"] = panel.loc[mask, "ds"].map(weekly_snap).fillna(0).astype(int)
    static = info.reset_index().rename(columns={"cat_id": "category", "dept_id": "subcategory",
                                                "store_id": "store", "state_id": "state"})
    return panel, static[["unique_id", "category", "subcategory", "store", "state"]]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", type=Path, required=True)
    parser.add_argument("--n", type=int, default=2000)
    parser.add_argument("--name", default="m5-weekly")
    args = parser.parse_args()
    panel, static = build(args.zip, args.n)
    entry = write_snapshot(args.name, panel, static,
                           note=f"M5 item-store series, Monday weeks, seeded sample n={args.n} seed={SEED}")
    print(json.dumps({args.name: entry}, indent=2))


if __name__ == "__main__":
    main()
