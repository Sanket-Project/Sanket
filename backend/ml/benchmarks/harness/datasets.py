"""Frozen dataset snapshots, pinned by SHA-256.

Snapshots live outside git (``data/benchmarks/snapshots``); only their hashes
are committed, in ``datasets.lock.json``. A run refuses a snapshot whose bytes
differ from the lock, so two scorecards can only be compared on identical data.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

SNAPSHOT_DIR = Path(__file__).resolve().parents[4] / "data" / "benchmarks" / "snapshots"
LOCK = Path(__file__).with_name("datasets.lock.json")


def _validate(panel: pd.DataFrame) -> None:
    missing = {"unique_id", "ds", "y", "observed"} - set(panel.columns)
    if missing:
        raise ValueError(f"panel is missing columns: {sorted(missing)}")
    if not (pd.to_datetime(panel["ds"]).dt.dayofweek == 0).all():
        raise ValueError("panel dates must be Mondays")
    if panel.duplicated(["unique_id", "ds"]).any():
        raise ValueError("panel has duplicate SKU-weeks")
    y = panel["y"].to_numpy(dtype=float)
    if not np.isfinite(y).all() or (y < 0).any():
        raise ValueError("sales must be finite and nonnegative")
    if not panel["observed"].isin([0, 1]).all():
        raise ValueError("observed must be 0 or 1")


def _read_lock(lock: Path) -> dict:
    return json.loads(lock.read_text(encoding="utf-8")) if lock.exists() else {}


def write_snapshot(name: str, panel: pd.DataFrame, static: pd.DataFrame, *,
                   snapshot_dir: Path = SNAPSHOT_DIR, lock: Path = LOCK, note: str = "") -> dict:
    _validate(panel)
    panel = panel.sort_values(["unique_id", "ds"]).reset_index(drop=True)
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    panel_path = snapshot_dir / f"{name}.panel.parquet"
    panel.to_parquet(panel_path, index=False)
    static.reset_index(drop=True).to_parquet(snapshot_dir / f"{name}.static.parquet", index=False)
    entry = {
        "sha256": hashlib.sha256(panel_path.read_bytes()).hexdigest(),
        "rows": int(len(panel)),
        "series": int(panel["unique_id"].nunique()),
        "weeks": int(panel["ds"].nunique()),
        "first": str(pd.Timestamp(panel["ds"].min()).date()),
        "last": str(pd.Timestamp(panel["ds"].max()).date()),
        "note": note,
    }
    locked = _read_lock(lock)
    locked[name] = entry
    lock.write_text(json.dumps(locked, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return entry


def load(name: str, *, snapshot_dir: Path = SNAPSHOT_DIR,
         lock: Path = LOCK) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    entry = _read_lock(lock).get(name)
    panel_path = snapshot_dir / f"{name}.panel.parquet"
    if entry is None or not panel_path.exists():
        raise FileNotFoundError(f"no locked snapshot named '{name}' in {snapshot_dir}")
    if hashlib.sha256(panel_path.read_bytes()).hexdigest() != entry["sha256"]:
        raise ValueError(f"snapshot hash mismatch for '{name}': the data changed since it was locked")
    return pd.read_parquet(panel_path), pd.read_parquet(snapshot_dir / f"{name}.static.parquet"), entry
