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
