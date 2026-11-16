# Forecast Evaluation Harness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A frozen, reproducible rolling-origin harness that scores the production forecast path and honest baselines on the same SKU-weeks, and a recorded baseline scorecard.

**Architecture:** A small package `backend/ml/benchmarks/harness/` of pure-pandas modules (metrics, segments, protocol, datasets) plus thin model adapters that call production code. A CLI runs one dataset × model set × split and writes JSON + Markdown with provenance. Data snapshots stay out of git; their hashes are committed.

**Tech Stack:** Python 3.12, pandas, numpy, pyarrow, pytest; `sanket_ml` (ZeroShotForecaster, correct_censored_demand, registry); chronos-forecasting 2.3.0.

**Spec:** `docs/superpowers/specs/2026-11-16-forecast-evaluation-harness-design.md`

## Global Constraints

- Run everything with `backend/ml/.venv/Scripts/python.exe -X utf8` from `backend/ml`.
- Weekly calendar is Monday 00:00 UTC. Generate dates with `freq="W-MON"`, never `"W"`.
- Any script that touches statsforecast needs an `if __name__ == "__main__":` guard (Windows spawn).
- No DB writes. No customer data in git: snapshots go to `data/benchmarks/snapshots/` (ignored).
- Do not import heavy libraries (torch, statsforecast, lightgbm) at module top level in `metrics.py`, `segments.py`, `protocol.py`, `datasets.py`; their tests must run in seconds.
- WAPE and bias are fractions × 100 (percent). Coverage is percent. Undefined values are `None`, never `0` or `NaN`.
- Commit by path only (`git commit -- <paths>`); the index holds the owner's staged work.
- Test split is run only with an explicit `--split test`, and each use is appended to `docs/audit/2026-11-16-fable/test_runs.log`.

## File structure

```
backend/ml/benchmarks/harness/
  __init__.py
  metrics.py          # score rows -> dict
  segments.py         # training history -> per-SKU segment labels
  protocol.py         # origins, validation/test split, horizon buckets
  datasets.py         # snapshot load + hash lock
  datasets.lock.json  # {name: {sha256, rows, series, weeks, first, last}}
  export_snapshot.py  # tenant -> parquet (CLI)
  m5.py               # M5 zip -> weekly parquet (CLI)
  models.py           # adapters returning [unique_id, ds, p10?, p50, p90?]
  run.py              # CLI: evaluate and write results
backend/ml/tests/test_harness_metrics.py
backend/ml/tests/test_harness_segments.py
backend/ml/tests/test_harness_protocol.py
backend/ml/tests/test_harness_datasets.py
backend/ml/tests/test_harness_m5.py
backend/ml/tests/test_harness_run.py
docs/audit/2026-11-16-fable/baseline_scorecard.md   # + results JSON per dataset
```

A scored-rows frame is the shared currency between modules:
`unique_id, ds, y, p50, [p10, p90], origin (Timestamp), h (1-based weeks ahead), scale (MASE denominator or NaN)`.

---

### Task 1: Metrics

**Files:** Create `benchmarks/harness/__init__.py`, `benchmarks/harness/metrics.py`; Test `tests/test_harness_metrics.py`

**Interfaces:**
- Produces: `score(rows: pd.DataFrame) -> dict` with keys `points, series, wape, bias_pct, mase, mase_series_excluded, pinball_p10, pinball_p50, pinball_p90, coverage_p10_p90, width_pct`.
- Produces: `fva(model_rows, baseline_rows) -> float | None` — baseline WAPE minus model WAPE on the inner join of `unique_id, ds, origin`.
- Produces: `mase_scale(history: np.ndarray, season: int = 52) -> tuple[float, int]` — returns `(scale, lag_used)`; lag is `season` when `len(history) >= 2*season`, else 1; scale is `nan` when undefined or below 1e-9.

- [ ] **Step 1: Write the failing tests**

```python
import numpy as np
import pandas as pd
import pytest

from benchmarks.harness.metrics import fva, mase_scale, score


def rows(**cols):
    n = len(cols["y"])
    base = {"unique_id": ["A"] * n, "ds": pd.date_range("2026-01-05", periods=n, freq="W-MON"),
            "origin": pd.Timestamp("2026-01-05"), "h": list(range(1, n + 1)), "scale": [np.nan] * n}
    return pd.DataFrame({**base, **cols})


def test_hand_computed_point_metrics():
    r = score(rows(y=[10.0, 30.0], p50=[12.0, 24.0]))
    assert r["points"] == 2 and r["series"] == 1
    assert r["wape"] == pytest.approx(20.0)        # (2 + 6) / 40
    assert r["bias_pct"] == pytest.approx(-10.0)   # (2 - 6) / 40
    assert r["pinball_p50"] == pytest.approx(2.0)  # mean(0.5*2, 0.5*6)
    assert r["coverage_p10_p90"] is None and r["pinball_p10"] is None and r["width_pct"] is None


def test_interval_metrics():
    r = score(rows(y=[10.0, 30.0], p50=[12.0, 24.0], p10=[9.0, 20.0], p90=[15.0, 28.0]))
    assert r["coverage_p10_p90"] == pytest.approx(50.0)
    assert r["width_pct"] == pytest.approx(35.0)    # mean width 7 / mean demand 20
    assert r["pinball_p10"] == pytest.approx(0.55)  # mean(0.1*1, 0.1*10)
    assert r["pinball_p90"] == pytest.approx(1.15)  # mean(0.1*5, 0.9*2)


def test_zero_demand_is_undefined_not_zero():
    r = score(rows(y=[0.0, 0.0], p50=[1.0, 2.0]))
    assert r["wape"] is None and r["bias_pct"] is None


def test_mase_averages_series_and_counts_excluded():
    a = rows(y=[10.0, 10.0], p50=[12.0, 12.0], scale=[4.0, 4.0])              # MAE 2 / 4 = 0.5
    b = rows(y=[5.0, 5.0], p50=[8.0, 8.0], scale=[2.0, 2.0]).assign(unique_id="B")  # 3 / 2 = 1.5
    c = rows(y=[1.0, 1.0], p50=[1.0, 1.0]).assign(unique_id="C")              # no scale
    r = score(pd.concat([a, b, c]))
    assert r["mase"] == pytest.approx(1.0) and r["mase_series_excluded"] == 1


def test_mase_scale_uses_seasonal_lag_only_with_two_seasons():
    y = np.arange(120, dtype=float)
    assert mase_scale(y) == (pytest.approx(52.0), 52)
    assert mase_scale(y[:60]) == (pytest.approx(1.0), 1)
    scale, _ = mase_scale(np.zeros(60))
    assert np.isnan(scale)


def test_fva_scores_only_shared_rows():
    model = rows(y=[10.0, 10.0], p50=[10.0, 10.0])
    naive = rows(y=[10.0, 10.0], p50=[12.0, 100.0]).iloc[:1]
    assert fva(model, naive) == pytest.approx(20.0)
    assert fva(model, naive.iloc[:0]) is None


def test_empty_rows():
    assert score(rows(y=[], p50=[]))["points"] == 0
```

- [ ] **Step 2:** Run `python -m pytest tests/test_harness_metrics.py -q`. Expected: collection error, `No module named 'benchmarks.harness'`.

- [ ] **Step 3: Implement** `metrics.py`:

```python
"""Forecast accuracy metrics on a scored-rows frame. Pure pandas/numpy."""
from __future__ import annotations

import numpy as np
import pandas as pd

KEYS = ["unique_id", "ds", "origin"]


def _pinball(y: np.ndarray, q_hat: np.ndarray, q: float) -> float:
    d = y - q_hat
    return float(np.mean(np.maximum(q * d, (q - 1) * d)))


def mase_scale(history: np.ndarray, season: int = 52) -> tuple[float, int]:
    y = np.asarray(history, dtype=float)
    lag = season if len(y) >= 2 * season else 1
    if len(y) <= lag:
        return float("nan"), lag
    scale = float(np.mean(np.abs(y[lag:] - y[:-lag])))
    return (scale if scale > 1e-9 else float("nan")), lag


def score(rows: pd.DataFrame) -> dict:
    out = dict.fromkeys(["wape", "bias_pct", "mase", "pinball_p10", "pinball_p50", "pinball_p90",
                         "coverage_p10_p90", "width_pct"])
    out.update(points=len(rows), series=int(rows["unique_id"].nunique()) if len(rows) else 0,
               mase_series_excluded=0)
    if not len(rows):
        return out
    y = rows["y"].to_numpy(dtype=float)
    p50 = rows["p50"].to_numpy(dtype=float)
    if not (np.isfinite(y).all() and np.isfinite(p50).all()):
        raise ValueError("actuals and p50 must be finite")
    total = float(np.abs(y).sum())
    if total > 0:
        out["wape"] = float(np.abs(p50 - y).sum() / total * 100)
        out["bias_pct"] = float((p50 - y).sum() / total * 100)
    out["pinball_p50"] = _pinball(y, p50, 0.5)
    if "scale" in rows:
        err = rows.assign(_e=np.abs(p50 - y)).groupby("unique_id").agg(e=("_e", "mean"), s=("scale", "first"))
        ok = err[np.isfinite(err.s) & (err.s > 1e-9)]
        out["mase_series_excluded"] = int(len(err) - len(ok))
        if len(ok):
            out["mase"] = float((ok.e / ok.s).mean())
    if {"p10", "p90"} <= set(rows.columns) and rows[["p10", "p90"]].notna().all().all():
        p10 = rows["p10"].to_numpy(dtype=float)
        p90 = rows["p90"].to_numpy(dtype=float)
        out["pinball_p10"] = _pinball(y, p10, 0.1)
        out["pinball_p90"] = _pinball(y, p90, 0.9)
        out["coverage_p10_p90"] = float(((y >= p10) & (y <= p90)).mean() * 100)
        if y.mean() > 0:
            out["width_pct"] = float((p90 - p10).mean() / y.mean() * 100)
    return out


def fva(model_rows: pd.DataFrame, baseline_rows: pd.DataFrame) -> float | None:
    """Baseline WAPE minus model WAPE on the SKU-weeks both forecast."""
    shared = model_rows.merge(baseline_rows[KEYS + ["p50"]], on=KEYS, suffixes=("", "_base"))
    if shared.empty:
        return None
    m = score(shared)["wape"]
    b = score(shared.assign(p50=shared["p50_base"]))["wape"]
    return None if m is None or b is None else b - m
```

- [ ] **Step 4:** Run the tests. Expected: 7 passed.
- [ ] **Step 5:** `git add backend/ml/benchmarks/harness backend/ml/tests/test_harness_metrics.py && git commit -m "feat(bench): harness metrics" -- backend/ml/benchmarks/harness backend/ml/tests/test_harness_metrics.py`

---

### Task 2: Segments

**Files:** Create `benchmarks/harness/segments.py`; Test `tests/test_harness_segments.py`

**Interfaces:**
- Produces: `classify(train: pd.DataFrame) -> pd.DataFrame` indexed by `unique_id` with string columns `velocity` (`fast|medium|slow`), `sb_class` (`smooth|erratic|intermittent|lumpy|no_demand`), `history` (`<26w|26-104w|104w+`).
- Rules: ADI = periods / non-zero periods; CV² = (std/mean)² of non-zero demand (population std). smooth: ADI < 1.32 and CV² < 0.49; erratic: ADI < 1.32, CV² ≥ 0.49; intermittent: ADI ≥ 1.32, CV² < 0.49; lumpy: both ≥. Velocity: terciles of mean weekly units over the last 26 training weeks, ranked across SKUs (ties broken by `unique_id`); with fewer than 3 SKUs everything is `medium`. History: count of training rows.

- [ ] **Step 1: Failing tests**

```python
import pandas as pd

from benchmarks.harness.segments import classify


def series(uid, values):
    return pd.DataFrame({"unique_id": uid, "ds": pd.date_range("2024-01-01", periods=len(values), freq="W-MON"), "y": values})


def test_syntetos_boylan_classes():
    train = pd.concat([
        series("smooth", [10, 11, 10, 9] * 10),
        series("erratic", [1, 30, 2, 40] * 10),
        series("intermittent", [5, 0, 0, 5, 0, 0] * 10),
        series("lumpy", [1, 0, 0, 40, 0, 0] * 10),
        series("dead", [0] * 30),
    ])
    got = classify(train).sb_class.to_dict()
    assert got == {"smooth": "smooth", "erratic": "erratic", "intermittent": "intermittent",
                   "lumpy": "lumpy", "dead": "no_demand"}


def test_history_buckets_and_velocity_terciles():
    train = pd.concat([series("a", [100] * 120), series("b", [10] * 60), series("c", [1] * 20)])
    got = classify(train)
    assert got.history.to_dict() == {"a": "104w+", "b": "26-104w", "c": "<26w"}
    assert got.velocity.to_dict() == {"a": "fast", "b": "medium", "c": "slow"}


def test_few_series_are_all_medium():
    assert classify(series("a", [5] * 30)).velocity.tolist() == ["medium"]
```

- [ ] **Step 2:** Run; expect ImportError.
- [ ] **Step 3: Implement** — group `train.sort_values("ds")` by `unique_id`; compute the three labels per the rules above; velocity via `rank(method="first")` on `(-mean_last_26, unique_id)` order then `pd.qcut(rank, 3, labels=["fast","medium","slow"])`.
- [ ] **Step 4:** Run; expect 3 passed.
- [ ] **Step 5:** Commit `feat(bench): harness segments` by path.

---

### Task 3: Protocol

**Files:** Create `benchmarks/harness/protocol.py`; Test `tests/test_harness_protocol.py`

**Interfaces:**
- Consumes: `benchmarks.rolling_origin.Fold`.
- Produces: `HORIZON_BUCKETS = {"1": (1, 1), "2-4": (2, 4), "5-8": (5, 8), "9-13": (9, 13), "14-26": (14, 26), "27-52": (27, 52)}` and `bucket_of(h: int) -> str`.
- Produces: `short_origins(panel, *, horizon=13, step=4, n_test=3, min_train=52) -> dict[str, list[pd.Timestamp]]` with keys `validation`, `test`. Test origins are the last `n_test` cutoffs `c` with `c + horizon weeks <= last_week + 1 week`, stepping back by `step`. Validation origins step back further from `first_test - horizon weeks`, while the panel has at least `min_train` weeks before the cutoff. Raises `ValueError("not enough history")` if either list would be empty.
- Produces: `long_origins(panel, *, horizon, min_train=52) -> list[pd.Timestamp]` — non-overlapping cutoffs from the end backwards.
- Produces: `make_fold(panel, cutoff, horizon, min_history=1) -> Fold` — train `ds < cutoff`, test `[cutoff, cutoff + horizon)`; series with fewer than `min_history` training rows go to `omitted` as `insufficient_history`.

- [ ] **Step 1: Failing tests**

```python
import pandas as pd
import pytest

from benchmarks.harness.protocol import bucket_of, long_origins, make_fold, short_origins


def panel(weeks):
    return pd.DataFrame({"unique_id": "A", "ds": pd.date_range("2024-10-28", periods=weeks, freq="W-MON"), "y": 1.0})


def test_short_origins_keep_validation_clear_of_test():
    p = panel(105)
    o = short_origins(p)
    last = p.ds.max()
    assert len(o["test"]) == 3 and o["test"] == sorted(o["test"])
    assert o["test"][-1] + pd.Timedelta(weeks=13) == last + pd.Timedelta(weeks=1)
    assert all(v + pd.Timedelta(weeks=13) <= o["test"][0] for v in o["validation"])
    assert all((v - p.ds.min()).days // 7 >= 52 for v in o["validation"])
    assert len(o["validation"]) == 5
    assert all(c.dayofweek == 0 for c in o["validation"] + o["test"])


def test_short_origins_refuse_too_little_history():
    with pytest.raises(ValueError, match="not enough history"):
        short_origins(panel(60))


def test_long_origins_do_not_overlap():
    o = long_origins(panel(105), horizon=52)
    assert len(o) == 1 and (o[0] - pd.Timestamp("2024-10-28")).days // 7 == 53
    assert len(long_origins(panel(105), horizon=26)) == 2


def test_fold_has_no_leakage_and_reports_short_series():
    p = pd.concat([panel(30), panel(30).iloc[26:].assign(unique_id="NEW")])
    cutoff = p.ds.min() + pd.Timedelta(weeks=28)
    f = make_fold(p, cutoff, 2, min_history=8)
    assert f.train.ds.max() < cutoff == f.test.ds.min()
    assert f.omitted == {"NEW": "insufficient_history"}
    assert set(f.test.unique_id) == {"A"}


def test_buckets():
    assert [bucket_of(h) for h in (1, 2, 4, 5, 13, 14, 52)] == ["1", "2-4", "2-4", "5-8", "9-13", "14-26", "27-52"]
    with pytest.raises(ValueError):
        bucket_of(53)
```

- [ ] **Step 2:** Run; expect ImportError.
- [ ] **Step 3: Implement** per the interface block. `make_fold` builds `Fold(cutoff, train, test, omitted)` after removing omitted series from both train and test.
- [ ] **Step 4:** Run; expect 5 passed.
- [ ] **Step 5:** Commit `feat(bench): harness protocol` by path.

---

### Task 4: Datasets and snapshots

**Files:** Create `benchmarks/harness/datasets.py`, `benchmarks/harness/export_snapshot.py`, `benchmarks/harness/datasets.lock.json`; Test `tests/test_harness_datasets.py`

**Interfaces:**
- Produces: `SNAPSHOT_DIR = <repo>/data/benchmarks/snapshots`, `LOCK = Path(__file__).with_name("datasets.lock.json")`.
- Produces: `write_snapshot(name, panel, static, *, snapshot_dir=SNAPSHOT_DIR, lock=LOCK, note="") -> dict` — validates the canonical panel (Monday dates, unique SKU-weeks, finite non-negative `y`, `observed` in {0,1}), sorts by `unique_id, ds`, writes `<name>.panel.parquet` and `<name>.static.parquet`, records `{sha256, rows, series, weeks, first, last, note}` in the lock, returns that entry.
- Produces: `load(name, *, snapshot_dir=SNAPSHOT_DIR, lock=LOCK) -> tuple[pd.DataFrame, pd.DataFrame, dict]` — raises `ValueError("snapshot hash mismatch")` when the panel file's SHA-256 differs from the lock, `FileNotFoundError` when absent.
- `export_snapshot.py` CLI: `python -m benchmarks.harness.export_snapshot --tenant-slug swecha-demo --industry fashion --name swecha-demo`. Looks up the tenant id, calls `HistoricalSalesLoader.load(tenant_id, industry, min_observations=1)` and `load_skus_metadata`, replaces `unique_id` with `sku_code` (so snapshots carry no database ids), and calls `write_snapshot`.

- [ ] **Step 1: Failing tests** — round trip returns identical frames; editing one byte of the parquet makes `load` raise `snapshot hash mismatch`; a Tuesday date, a duplicate SKU-week and a negative `y` each make `write_snapshot` raise `ValueError`.

```python
import pandas as pd
import pytest

from benchmarks.harness.datasets import load, write_snapshot


def panel():
    return pd.DataFrame({"unique_id": ["A", "A", "B"], "ds": pd.to_datetime(["2026-01-05", "2026-01-12", "2026-01-12"]),
                         "y": [1.0, 0.0, 3.0], "observed": [1, 0, 1]})


def static():
    return pd.DataFrame({"unique_id": ["A", "B"], "category": ["x", "y"]})


def test_round_trip_and_lock(tmp_path):
    lock = tmp_path / "lock.json"
    entry = write_snapshot("t", panel(), static(), snapshot_dir=tmp_path, lock=lock)
    got, got_static, meta = load("t", snapshot_dir=tmp_path, lock=lock)
    pd.testing.assert_frame_equal(got, panel())
    assert meta == entry and entry["series"] == 2 and entry["weeks"] == 2 and len(entry["sha256"]) == 64
    assert got_static.category.tolist() == ["x", "y"]


def test_tampered_snapshot_is_refused(tmp_path):
    lock = tmp_path / "lock.json"
    write_snapshot("t", panel(), static(), snapshot_dir=tmp_path, lock=lock)
    write_snapshot("other", panel().assign(y=9.0), static(), snapshot_dir=tmp_path, lock=tmp_path / "other.json")
    (tmp_path / "t.panel.parquet").write_bytes((tmp_path / "other.panel.parquet").read_bytes())
    with pytest.raises(ValueError, match="hash mismatch"):
        load("t", snapshot_dir=tmp_path, lock=lock)


@pytest.mark.parametrize("bad", [
    lambda p: p.assign(ds=p.ds + pd.Timedelta(days=1)),
    lambda p: pd.concat([p, p.iloc[:1]]),
    lambda p: p.assign(y=[-1.0, 0.0, 3.0]),
])
def test_invalid_panels_are_refused(tmp_path, bad):
    with pytest.raises(ValueError):
        write_snapshot("t", bad(panel()), static(), snapshot_dir=tmp_path, lock=tmp_path / "lock.json")
```

- [ ] **Step 2:** Run; expect ImportError.
- [ ] **Step 3:** Implement `datasets.py` (parquet via pyarrow, `hashlib.sha256` of the panel file bytes, lock JSON written with `indent=2, sort_keys=True`). Then implement `export_snapshot.py`.
- [ ] **Step 4:** Run tests; expect 5 passed.
- [ ] **Step 5:** Export both tenants (Postgres must be up):
  `python -X utf8 -m benchmarks.harness.export_snapshot --tenant-slug swecha-demo --industry fashion --name swecha-demo` and the same for `sample-ethnicwear`. Expected: lock shows 36 series / 105 weeks and 480 series / 20 weeks.
- [ ] **Step 6:** Commit code, tests and `datasets.lock.json` by path as `feat(bench): frozen dataset snapshots`.

---

### Task 5: M5 weekly panel

**Files:** Create `benchmarks/harness/m5.py`; Test `tests/test_harness_m5.py`

**Interfaces:**
- Produces: `to_weekly(daily: pd.DataFrame) -> pd.DataFrame` — input `unique_id, date, y, [sell_price, event, snap]`; output canonical weekly panel with `ds` = Monday of `date`, `y` summed, `sell_price` mean, `event` and `snap` max, `observed=1`; incomplete first and last weeks (fewer than 7 days present) are dropped.
- Produces: `sample_ids(weekly, n, seed=25102026) -> list[str]` — equal allocation across the four Syntetos-Boylan classes from `segments.classify` on the first 104 weeks, seeded; a class with fewer series than its share contributes all of them.
- CLI: `python -m benchmarks.harness.m5 --zip <repo>/data/benchmarks/m5/m5.zip --n 2000 --name m5-weekly` reads the CSVs straight from the zip, melts to daily, calls `to_weekly`, samples and calls `write_snapshot` with static `category, dept, store, state`.

- [ ] **Step 1: Failing tests**

```python
import pandas as pd

from benchmarks.harness.m5 import sample_ids, to_weekly


def test_days_bucket_to_monday_weeks_and_partial_weeks_drop():
    days = pd.date_range("2026-01-03", "2026-01-20")  # Sat .. Tue
    daily = pd.DataFrame({"unique_id": "A", "date": days, "y": 1.0, "sell_price": 2.0,
                          "event": [int(d == pd.Timestamp("2026-01-07")) for d in days], "snap": 0})
    w = to_weekly(daily)
    assert w.ds.tolist() == [pd.Timestamp("2026-01-05"), pd.Timestamp("2026-01-12")]
    assert w.y.tolist() == [7.0, 7.0] and w.event.tolist() == [1, 0] and w.observed.tolist() == [1, 1]


def test_sampling_is_seeded_and_bounded():
    weeks = pd.date_range("2024-01-01", periods=110, freq="W-MON")
    weekly = pd.concat([pd.DataFrame({"unique_id": f"s{i}", "ds": weeks, "y": float(i % 7 + 1), "observed": 1}) for i in range(50)])
    a, b = sample_ids(weekly, 20), sample_ids(weekly, 20)
    assert a == b and len(a) == 20 and len(set(a)) == 20
```

- [ ] **Step 2:** Run; expect ImportError.
- [ ] **Step 3:** Implement. Before writing the CLI, list the zip's members (`zipfile.ZipFile(path).namelist()`) and adapt to the file names actually present; fail with a clear message if the sales, calendar or price file is missing.
- [ ] **Step 4:** Run tests; expect 2 passed. Run the CLI; expected: lock entry `m5-weekly` with 2000 series and about 277 weeks.
- [ ] **Step 5:** Commit by path as `feat(bench): M5 weekly snapshot`.

---

### Task 6: Model adapters and runner

**Files:** Create `benchmarks/harness/models.py`, `benchmarks/harness/run.py`; Test `tests/test_harness_run.py`

**Interfaces:**
- `models.py` produces `Adapter(name: str, predict: Callable[[pd.DataFrame, int], pd.DataFrame], min_history: int, note: str = "")` and `build(names: list[str], settings) -> dict[str, Adapter]`. Names: `last_value`, `ma4`, `ma13`, `seasonal_naive` (min_history 52), `chronos` (min_history = `settings.zero_shot_min_observations`; applies `rolling_origin.chronos_training`, trims to `zero_shot_default_context_weeks`, calls `ZeroShotForecaster(settings)._chronos_predict(arrays, horizon, settings.zero_shot_num_samples)`, clips at zero and enforces `p10 <= p50 <= p90` exactly as `ZeroShotForecaster.forecast` does), and `zoo:<registry name>` (fits the registered wrapper on `train`, calls `predict(horizon)`).
- `run.py` produces `evaluate(panel, adapters, origins, horizon) -> dict` and `main()`.
  - For each origin and adapter: `make_fold(panel, origin, horizon, adapter.min_history)`, predict, inner-join to the fold's test rows, add `origin`, `h`, `scale` (from `mase_scale` of each series' training history) and segment labels from `classify(fold.train)`.
  - A forecast with missing, duplicate or misdated SKU-weeks, or non-finite values, raises `ValueError`.
  - An adapter that raises is recorded as `{"status": "failed", "error": "<type>: <message>"}` and the run continues.
  - Result: `{"models": {name: {"status", "full": score, "shared": score, "fva_vs_seasonal_naive", "by_horizon": {...}, "by_segment": {dimension: {label: score}}, "omitted": {reason: count}}}, "shared_points": int}` where `shared` is scored on the SKU-week-origin keys every successful model forecast.
- CLI: `python -m benchmarks.harness.run --dataset swecha-demo --protocol short --split validation --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-validation`. Writes `results.json` (with `provenance`: git SHA, dirty flag, dataset lock entry, package versions, chronos repo and revision, seed, sample count, argv) and `scorecard.md`. `--split test` appends a line to `docs/audit/2026-11-16-fable/test_runs.log`.

- [ ] **Step 1: Failing tests** (no heavy imports — adapters are built inline)

```python
import numpy as np
import pandas as pd
import pytest

from benchmarks.harness.models import Adapter, build
from benchmarks.harness.run import evaluate


def panel(weeks=80, uids=("A", "B")):
    ds = pd.date_range("2025-01-06", periods=weeks, freq="W-MON")
    return pd.concat([pd.DataFrame({"unique_id": u, "ds": ds, "y": 10.0 + i, "observed": 1}) for i, u in enumerate(uids)])


def constant(value, name="c", min_history=1):
    def predict(train, horizon):
        return pd.concat([pd.DataFrame({"unique_id": u, "ds": pd.date_range(g.ds.max() + pd.Timedelta(weeks=1), periods=horizon, freq="W-MON"), "p50": value})
                          for u, g in train.groupby("unique_id")])
    return Adapter(name, predict, min_history)


def test_baselines_are_exact_on_flat_demand():
    p = panel()
    adapters = build(["last_value", "ma4", "ma13", "seasonal_naive"], settings=None)
    result = evaluate(p, adapters, [p.ds.iloc[60]], 13)
    for name in adapters:
        assert result["models"][name]["full"]["wape"] == pytest.approx(0.0)
    assert set(result["models"]["ma4"]["by_horizon"]) == {"1", "2-4", "5-8", "9-13"}
    assert result["models"]["ma4"]["by_horizon"]["2-4"]["points"] == 6


def test_shared_scoring_uses_the_intersection():
    p = pd.concat([panel(uids=("A",)), panel(weeks=20, uids=("NEW",)).assign(ds=lambda d: d.ds + pd.Timedelta(weeks=60))])
    result = evaluate(p, {"wide": constant(10.0, "wide"), "narrow": constant(10.0, "narrow", min_history=52)}, [p.ds.max() - pd.Timedelta(weeks=3)], 4)
    assert result["models"]["wide"]["full"]["series"] == 2
    assert result["models"]["narrow"]["full"]["series"] == 1
    assert result["models"]["wide"]["shared"]["series"] == 1 == result["models"]["narrow"]["shared"]["series"]
    assert result["models"]["narrow"]["omitted"] == {"insufficient_history": 1}


def test_failing_model_is_reported_not_hidden():
    def boom(train, horizon):
        raise RuntimeError("no weights")
    p = panel()
    result = evaluate(p, {"ok": constant(10.0), "bad": Adapter("bad", boom, 1)}, [p.ds.iloc[60]], 4)
    assert result["models"]["bad"] == {"status": "failed", "error": "RuntimeError: no weights"}
    assert result["models"]["ok"]["status"] == "ok"


def test_misdated_forecast_is_rejected():
    def shifted(train, horizon):
        return constant(10.0).predict(train, horizon).assign(ds=lambda d: d.ds + pd.Timedelta(days=1))
    p = panel()
    with pytest.raises(ValueError, match="forecast dates"):
        evaluate(p, {"bad": Adapter("bad", shifted, 1)}, [p.ds.iloc[60]], 4)


def test_segments_come_from_training_history():
    p = panel()
    result = evaluate(p, {"c": constant(10.0)}, [p.ds.iloc[60]], 4)
    assert set(result["models"]["c"]["by_segment"]) == {"velocity", "sb_class", "history"}
    assert result["models"]["c"]["by_segment"]["history"]["26-104w"]["series"] == 2
```

- [ ] **Step 2:** Run; expect ImportError.
- [ ] **Step 3:** Implement `models.py` baselines (pure numpy; `seasonal_naive` uses `y[-52:][np.arange(horizon) % 52]`), then `run.evaluate`. A misdated forecast is a `ValueError` and is **not** swallowed by the failed-model handler: catch adapter exceptions around `adapter.predict` only, validate afterwards.
- [ ] **Step 4:** Run; expect 5 passed. Then add the `chronos` and `zoo:` adapters and `main()`.
- [ ] **Step 5:** Determinism check: run the `swecha-demo` validation command twice with `--models chronos,seasonal_naive`; the two `results.json` files must be identical after removing `provenance.timestamp`.
- [ ] **Step 6:** Run the full ML suite: `python -X utf8 -m pytest tests -q`. Expected: all green, including `tests/test_backtest_skill.py`.
- [ ] **Step 7:** Commit by path as `feat(bench): harness runner and model adapters`.

---

### Task 7: Baseline scorecard

**Files:** Create `docs/audit/2026-11-16-fable/baseline_scorecard.md` and per-dataset result folders.

- [ ] **Step 1:** For each of `swecha-demo`, `m5-weekly`: run the short protocol on `validation` and on `test` with `last_value,ma4,ma13,seasonal_naive,chronos`. For `sample-ethnicwear` (20 weeks) run a reduced protocol: `--horizon 4 --step 2 --min-train 8 --n-test 2`, without `seasonal_naive`. Run the long protocol (26, 52) where history allows.
- [ ] **Step 2:** Run each zoo member on `swecha-demo` validation one at a time (`--models zoo:croston`, …). Record status, error or scores, and wall time.
- [ ] **Step 3:** Write `baseline_scorecard.md`: per dataset a table (model × WAPE, MASE, bias, pinball P50, coverage, width, FVA, points), the by-horizon and by-segment tables for Chronos and seasonal naive, the zoo status table, what could not be measured and why, and the exact command for every table.
- [ ] **Step 4:** Run the repo verification commands (frontend typecheck/lint/test; `cd backend && uv run pytest`; `cd backend/ml && python -m pytest tests/test_backtest_skill.py -q`) and record real output.
- [ ] **Step 5:** Commit the scorecard and JSON by path as `docs(audit): baseline forecast scorecard`.

## Self-review

- Spec coverage: layout (T1–T6), protocol short/long (T3, T6 CLI), metrics incl. FVA (T1), segments (T2), production-path Chronos adapter (T6), datasets and hash lock (T4, T5), provenance and determinism (T6), test-split log (T6), scorecard (T7). The spec's "t5-large only if weights are available" is covered by T7's model list being config-driven; large weights are not downloaded in this plan.
- The `--horizon/--step/--min-train/--n-test` flags used in T7 map directly to `short_origins` arguments from T3.
