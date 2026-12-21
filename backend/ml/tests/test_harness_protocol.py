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
