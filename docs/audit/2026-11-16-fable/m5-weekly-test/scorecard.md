# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `279e69677e` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/m5-weekly-test`

## Same SKU-weeks for every model (76297 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 58.2 | 0.955 | -8.6 | 2.67 | — | — | 11.4 | 1964 | 76297 |
| ma4 | 52.5 | 0.858 | -6.5 | 2.41 | — | — | 17.1 | 1964 | 76297 |
| ma13 | 52.0 | 0.846 | -10.8 | 2.38 | — | — | 17.6 | 1964 | 76297 |
| seasonal_naive | 69.7 | 1.091 | -14.4 | 3.19 | — | — | 0.0 | 1964 | 76297 |
| chronos | 52.6 | 0.850 | -21.7 | 2.41 | 73.1 | 101.6 | 17.0 | 1964 | 76297 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 58.4 | 0.964 | -8.7 | 2.65 | — | — | 11.4 | 2000 | 77987 |
| ma4 | 52.7 | 0.865 | -6.6 | 2.39 | — | — | 17.1 | 2000 | 77987 |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | 17.6 | 2000 | 77987 |
| seasonal_naive | 69.7 | 1.091 | -14.4 | 3.19 | — | — | 0.0 | 1964 | 76297 |
| chronos | 52.8 | 0.857 | -21.9 | 2.40 | 73.0 | 101.9 | 17.0 | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| last_value | 45.6 / — | 51.9 / — | 58.1 / — | 64.4 / — |
| ma4 | 41.8 / — | 46.8 / — | 52.4 / — | 58.0 / — |
| ma13 | 46.8 / — | 49.3 / — | 52.3 / — | 54.4 / — |
| seasonal_naive | 70.4 / — | 70.0 / — | 70.6 / — | 68.6 / — |
| chronos | 40.7 / 79.0 | 47.8 / 74.5 | 53.2 / 73.0 | 57.2 / 71.2 |
| *points* | 5869 | 17607 | 23476 | 29345 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 51.9 / — | 75.2 / — | 94.5 / — |
| ma4 | 46.7 / — | 67.2 / — | 88.3 / — |
| ma13 | 46.3 / — | 66.3 / — | 88.8 / — |
| seasonal_naive | 63.2 / — | 85.0 / — | 112.3 / — |
| chronos | 47.0 / 66.6 | 67.0 / 73.3 | 87.4 / 79.5 |
| *points* | 25623 | 25142 | 25532 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| last_value | 61.1 / — | 70.4 / — | 73.3 / — | 49.0 / — |
| ma4 | 54.9 / — | 66.7 / — | 65.5 / — | 43.6 / — |
| ma13 | 54.0 / — | 69.3 / — | 67.2 / — | 41.9 / — |
| seasonal_naive | 73.7 / — | 80.4 / — | 95.7 / — | 57.2 / — |
| chronos | 52.9 / 69.3 | 64.9 / 76.3 | 70.6 / 76.6 | 44.1 / 69.8 |
| *points* | 13754 | 20267 | 18616 | 23660 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w |
| --- | --- | --- |
| last_value | 57.4 / — | 68.7 / — |
| ma4 | 51.9 / — | 60.7 / — |
| ma13 | 51.3 / — | 60.7 / — |
| seasonal_naive | 68.1 / — | 89.1 / — |
| chronos | 51.8 / 73.1 | 62.4 / 73.6 |
| *points* | 67353 | 8944 |

## Notes

- `last_value`: last complete week, repeated (16.4s)
- `ma4`: mean of the last 4 weeks (16.8s)
- `ma13`: mean of the last 13 weeks (14.9s)
- `seasonal_naive`: same week last year (16.8s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (4122.0s)
- `last_value` left out {'insufficient_history': 1} (series × origins)
- `ma4` left out {'insufficient_history': 1} (series × origins)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `seasonal_naive` left out {'insufficient_history': 131} (series × origins)
- `chronos` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
