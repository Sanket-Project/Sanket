# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-03, 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --max-validation-origins 3 --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/m5-weekly-validation`

## Same SKU-weeks for every model (73827 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 63.0 | 1.035 | 1.2 | 2.66 | — | — | 9.1 | 1901 | 73827 |
| ma4 | 59.0 | 0.961 | 6.2 | 2.50 | — | — | 13.0 | 1901 | 73827 |
| ma13 | 58.9 | 0.979 | 3.8 | 2.49 | — | — | 13.2 | 1901 | 73827 |
| seasonal_naive | 72.1 | 1.211 | -10.2 | 3.05 | — | — | 0.0 | 1901 | 73827 |
| chronos | 56.6 | 0.946 | -18.7 | 2.40 | 74.3 | 108.4 | 15.5 | 1901 | 73827 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 63.1 | 1.068 | 0.8 | 2.61 | — | — | 9.1 | 1995 | 77805 |
| ma4 | 59.2 | 0.996 | 5.8 | 2.44 | — | — | 13.0 | 1995 | 77805 |
| ma13 | 59.0 | 1.015 | 3.5 | 2.44 | — | — | 13.2 | 1995 | 77805 |
| seasonal_naive | 72.1 | 1.211 | -10.2 | 3.05 | — | — | 0.0 | 1901 | 73827 |
| chronos | 57.0 | 0.987 | -18.8 | 2.35 | 74.1 | 109.4 | 15.5 | 1995 | 77714 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| last_value | 42.3 / — | 52.8 / — | 62.2 / — | 75.0 / — |
| ma4 | 39.9 / — | 48.9 / — | 58.2 / — | 70.8 / — |
| ma13 | 45.4 / — | 51.5 / — | 57.8 / — | 67.7 / — |
| seasonal_naive | 74.0 / — | 73.8 / — | 71.7 / — | 70.9 / — |
| chronos | 39.5 / 77.4 | 49.7 / 76.3 | 57.7 / 73.8 | 64.2 / 72.8 |
| *points* | 5679 | 17037 | 22716 | 28395 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 57.5 / — | 76.1 / — | 98.5 / — |
| ma4 | 54.5 / — | 68.9 / — | 92.0 / — |
| ma13 | 54.1 / — | 69.7 / — | 92.4 / — |
| seasonal_naive | 64.0 / — | 89.3 / — | 131.2 / — |
| chronos | 51.5 / 67.0 | 68.9 / 74.0 | 90.7 / 81.8 |
| *points* | 24921 | 24063 | 24843 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| last_value | 70.7 / — | 74.5 / — | 77.6 / — | 51.7 / — |
| ma4 | 69.0 / — | 71.3 / — | 72.3 / — | 46.6 / — |
| ma13 | 69.8 / — | 73.2 / — | 73.3 / — | 45.0 / — |
| seasonal_naive | 76.5 / — | 87.9 / — | 96.7 / — | 59.5 / — |
| chronos | 63.0 / 67.3 | 68.1 / 79.1 | 72.6 / 78.4 | 46.0 / 70.8 |
| *points* | 13416 | 20046 | 18213 | 22152 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w |
| --- | --- | --- |
| last_value | 63.1 / — | 62.0 / — |
| ma4 | 59.0 / — | 59.1 / — |
| ma13 | 58.7 / — | 60.6 / — |
| seasonal_naive | 70.3 / — | 87.5 / — |
| chronos | 56.2 / 74.3 | 60.0 / 74.1 |
| *points* | 64155 | 9672 |

## Notes

- `last_value`: last complete week, repeated (9.1s)
- `ma4`: mean of the last 4 weeks (8.5s)
- `ma13`: mean of the last 13 weeks (8.8s)
- `seasonal_naive`: same week last year (7.8s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (4207.7s)
- `last_value` left out {'insufficient_history': 8} (series × origins)
- `ma4` left out {'insufficient_history': 8} (series × origins)
- `ma13` left out {'insufficient_history': 8} (series × origins)
- `seasonal_naive` left out {'insufficient_history': 314} (series × origins)
- `chronos` left out {'insufficient_history': 15} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
