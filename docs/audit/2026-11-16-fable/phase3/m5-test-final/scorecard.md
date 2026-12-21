# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: ``.

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models seasonal_naive,ma13,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/m5-test-final`

## Same SKU-weeks for every model (76297 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 69.7 | 1.091 | -14.4 | 3.19 | — | — | 0.0 | 1964 | 76297 |
| ma13 | 52.0 | 0.846 | -10.8 | 2.38 | — | — | 17.6 | 1964 | 76297 |
| chronos2_cross | 49.1 | 0.807 | -14.8 | 2.25 | 73.3 | 144.7 | 20.6 | 1964 | 76297 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 69.7 | 1.091 | -14.4 | 3.19 | — | — | 0.0 | 1964 | 76297 |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | 17.6 | 2000 | 77987 |
| chronos2_cross | 49.2 | 0.814 | -14.9 | 2.23 | 73.4 | 145.1 | 20.6 | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 70.4 / — | 70.0 / — | 70.6 / — | 68.6 / — |
| ma13 | 46.8 / — | 49.3 / — | 52.3 / — | 54.4 / — |
| chronos2_cross | 38.7 / 74.3 | 44.9 / 73.5 | 49.8 / 73.2 | 52.9 / 73.0 |
| *points* | 5869 | 17607 | 23476 | 29345 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 63.2 / — | 85.0 / — | 112.3 / — |
| ma13 | 46.3 / — | 66.3 / — | 88.8 / — |
| chronos2_cross | 43.6 / 78.6 | 61.7 / 75.7 | 86.3 / 65.5 |
| *points* | 25623 | 25142 | 25532 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| seasonal_naive | 73.7 / — | 80.4 / — | 95.7 / — | 57.2 / — |
| ma13 | 54.0 / — | 69.3 / — | 67.2 / — | 41.9 / — |
| chronos2_cross | 50.4 / 78.2 | 61.8 / 68.0 | 64.6 / 69.8 | 40.5 / 77.7 |
| *points* | 13754 | 20267 | 18616 | 23660 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w |
| --- | --- | --- |
| seasonal_naive | 68.1 / — | 89.1 / — |
| ma13 | 51.3 / — | 60.7 / — |
| chronos2_cross | 48.3 / 73.3 | 58.5 / 73.0 |
| *points* | 67353 | 8944 |

## Notes

- `seasonal_naive`: same week last year (15.7s)
- `ma13`: mean of the last 13 weeks (17.6s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (328.5s)
- `seasonal_naive` left out {'insufficient_history': 131} (series × origins)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `chronos2_cross` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
