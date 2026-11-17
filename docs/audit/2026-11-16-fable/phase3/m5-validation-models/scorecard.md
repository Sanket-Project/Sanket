# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-03, 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --max-validation-origins 3 --models seasonal_naive,ma13,chronos_bolt_small,chronos2,chronos2_cross,cal:chronos2 --out ../../docs/audit/2026-11-16-fable/phase3/m5-validation-models`

## Same SKU-weeks for every model (73827 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 72.1 | 1.211 | -10.2 | 3.05 | — | — | 0.0 | 1901 | 73827 |
| ma13 | 58.9 | 0.979 | 3.8 | 2.49 | — | — | 13.2 | 1901 | 73827 |
| chronos_bolt_small | 53.8 | 0.926 | -11.7 | 2.28 | 79.0 | 160.4 | 18.2 | 1901 | 73827 |
| chronos2 | 53.1 | 0.940 | -11.0 | 2.25 | 75.3 | 157.3 | 19.0 | 1901 | 73827 |
| chronos2_cross | 53.2 | 0.937 | -8.9 | 2.25 | 73.8 | 162.9 | 18.8 | 1901 | 73827 |
| cal:chronos2 | 53.1 | 0.940 | -11.0 | 2.25 | 79.9 | 171.7 | 19.0 | 1901 | 73827 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 72.1 | 1.211 | -10.2 | 3.05 | — | — | 0.0 | 1901 | 73827 |
| ma13 | 59.0 | 1.015 | 3.5 | 2.44 | — | — | 13.2 | 1995 | 77805 |
| chronos_bolt_small | 54.2 | 0.967 | -11.9 | 2.24 | 79.1 | 161.9 | 18.2 | 1995 | 77714 |
| chronos2 | 53.4 | 0.981 | -11.2 | 2.21 | 75.6 | 158.7 | 19.0 | 1995 | 77714 |
| chronos2_cross | 53.5 | 0.975 | -9.2 | 2.21 | 74.2 | 164.0 | 18.8 | 1995 | 77714 |
| cal:chronos2 | 53.4 | 0.981 | -11.2 | 2.21 | 80.1 | 173.1 | 19.0 | 1995 | 77714 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 74.0 / — | 73.8 / — | 71.7 / — | 70.9 / — |
| ma13 | 45.4 / — | 51.5 / — | 57.8 / — | 67.7 / — |
| chronos_bolt_small | 38.4 / 79.7 | 47.4 / 80.1 | 54.4 / 78.8 | 61.1 / 78.4 |
| chronos2 | 37.8 / 76.4 | 46.3 / 77.5 | 53.3 / 75.7 | 60.9 / 73.4 |
| chronos2_cross | 38.1 / 74.5 | 46.7 / 75.9 | 53.3 / 73.7 | 60.9 / 72.5 |
| cal:chronos2 | 37.8 / 80.4 | 46.3 / 80.3 | 53.3 / 79.8 | 60.9 / 79.7 |
| *points* | 5679 | 17037 | 22716 | 28395 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 64.0 / — | 89.3 / — | 131.2 / — |
| ma13 | 54.1 / — | 69.7 / — | 92.4 / — |
| chronos_bolt_small | 48.6 / 79.0 | 66.5 / 78.2 | 88.5 / 79.8 |
| chronos2 | 47.9 / 77.2 | 65.3 / 75.1 | 88.4 / 73.5 |
| chronos2_cross | 48.4 / 78.1 | 63.7 / 75.3 | 88.4 / 68.0 |
| cal:chronos2 | 47.9 / 80.9 | 65.3 / 78.6 | 88.4 / 80.2 |
| *points* | 24921 | 24063 | 24843 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| seasonal_naive | 76.5 / — | 87.9 / — | 96.7 / — | 59.5 / — |
| ma13 | 69.8 / — | 73.2 / — | 73.3 / — | 45.0 / — |
| chronos_bolt_small | 59.5 / 77.5 | 65.0 / 79.4 | 69.1 / 79.5 | 43.9 / 79.1 |
| chronos2 | 59.2 / 75.1 | 65.5 / 74.1 | 67.9 / 74.9 | 42.7 / 76.8 |
| chronos2_cross | 58.7 / 77.0 | 64.9 / 70.3 | 66.7 / 69.5 | 43.6 / 78.5 |
| cal:chronos2 | 59.2 / 78.1 | 65.5 / 80.3 | 67.9 / 80.3 | 42.7 / 80.3 |
| *points* | 13416 | 20046 | 18213 | 22152 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w |
| --- | --- | --- |
| seasonal_naive | 70.3 / — | 87.5 / — |
| ma13 | 58.7 / — | 60.6 / — |
| chronos_bolt_small | 53.4 / 79.0 | 57.5 / 78.9 |
| chronos2 | 52.6 / 75.3 | 57.3 / 75.3 |
| chronos2_cross | 52.8 / 73.6 | 56.8 / 74.8 |
| cal:chronos2 | 52.6 / 80.0 | 57.3 / 79.2 |
| *points* | 64155 | 9672 |

## Notes

- `seasonal_naive`: same week last year (15.5s)
- `ma13`: mean of the last 13 weeks (15.8s)
- `chronos_bolt_small`: amazon/chronos-bolt-small@772f3d25, context 104w (77.1s)
- `chronos2`: amazon/chronos-2@29ec3766, context 104w (341.3s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (280.3s)
- `cal:chronos2`: amazon/chronos-2@29ec3766, context 104w; band calibrated on 3 in-sample backtests (1016.2s)
- `seasonal_naive` left out {'insufficient_history': 314} (series × origins)
- `ma13` left out {'insufficient_history': 8} (series × origins)
- `chronos_bolt_small` left out {'insufficient_history': 15} (series × origins)
- `chronos2` left out {'insufficient_history': 15} (series × origins)
- `chronos2_cross` left out {'insufficient_history': 15} (series × origins)
- `cal:chronos2` left out {'insufficient_history': 15} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
