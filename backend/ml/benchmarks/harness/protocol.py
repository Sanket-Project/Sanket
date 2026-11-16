"""Rolling-origin protocol: cutoffs, the validation/test split, horizon buckets.

A cutoff is a Monday. Training is ``ds < cutoff``; the test window is
``[cutoff, cutoff + horizon weeks)``.
"""
from __future__ import annotations

import pandas as pd

from benchmarks.rolling_origin import Fold

HORIZON_BUCKETS: dict[str, tuple[int, int]] = {
    "1": (1, 1), "2-4": (2, 4), "5-8": (5, 8), "9-13": (9, 13), "14-26": (14, 26), "27-52": (27, 52),
}
WEEK = pd.Timedelta(weeks=1)


def bucket_of(h: int) -> str:
    for name, (low, high) in HORIZON_BUCKETS.items():
        if low <= h <= high:
            return name
    raise ValueError(f"horizon step {h} is outside the supported buckets")


def _bounds(panel: pd.DataFrame) -> tuple[pd.Timestamp, pd.Timestamp]:
    first, last = pd.Timestamp(panel["ds"].min()), pd.Timestamp(panel["ds"].max())
    if first.dayofweek != 0 or last.dayofweek != 0:
        raise ValueError("panel dates must be Mondays")
    return first, last


def short_origins(panel: pd.DataFrame, *, horizon: int = 13, step: int = 4, n_test: int = 3,
                  min_train: int = 52) -> dict[str, list[pd.Timestamp]]:
    """Test = the last ``n_test`` cutoffs. Validation = earlier cutoffs whose
    whole window ends before the first test cutoff, so tuning never sees test weeks."""
    first, last = _bounds(panel)
    earliest = first + min_train * WEEK
    newest = last + WEEK - horizon * WEEK
    test = sorted(c for c in (newest - i * step * WEEK for i in range(n_test)) if c >= earliest)
    validation: list[pd.Timestamp] = []
    if test:
        cutoff = test[0] - horizon * WEEK
        while cutoff >= earliest:
            validation.append(cutoff)
            cutoff -= step * WEEK
    if len(test) < n_test or not validation:
        raise ValueError(
            f"not enough history for {n_test} test origins plus validation "
            f"(horizon {horizon}, min_train {min_train}, {(last - first).days // 7 + 1} weeks)"
        )
    return {"validation": sorted(validation), "test": test}


def long_origins(panel: pd.DataFrame, *, horizon: int, min_train: int = 52) -> list[pd.Timestamp]:
    """Non-overlapping cutoffs, newest first, while ``min_train`` weeks precede them."""
    first, last = _bounds(panel)
    out: list[pd.Timestamp] = []
    cutoff = last + WEEK - horizon * WEEK
    while cutoff >= first + min_train * WEEK:
        out.append(cutoff)
        cutoff -= horizon * WEEK
    return sorted(out)


def make_fold(panel: pd.DataFrame, cutoff, horizon: int, min_history: int = 1) -> Fold:
    cutoff = pd.Timestamp(cutoff)
    if cutoff.dayofweek != 0:
        raise ValueError("cutoff must be a Monday")
    train = panel[panel["ds"] < cutoff]
    test = panel[(panel["ds"] >= cutoff) & (panel["ds"] < cutoff + horizon * WEEK)]
    counts = train.groupby("unique_id").size()
    seen = pd.unique(pd.concat([train["unique_id"], test["unique_id"]]))
    omitted = {str(uid): "insufficient_history" for uid in seen if counts.get(uid, 0) < min_history}
    keep = lambda frame: frame[~frame["unique_id"].astype(str).isin(omitted)].copy()  # noqa: E731
    return Fold(cutoff, keep(train), keep(test), omitted)
