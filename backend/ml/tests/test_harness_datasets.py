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
