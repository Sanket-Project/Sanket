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
