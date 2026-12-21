# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models seasonal_naive,chronos2,chronos2_cross,chronos_bolt_small,cal13:chronos2,cal13:chronos_bolt_small --out ../../docs/audit/2026-11-16-fable/phase3/swecha-validation-cal13`

## Same SKU-weeks for every model (2340 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.4 | 1.230 | -4.8 | 4.72 | — | — | 0.0 | 36 | 2340 |
| chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 80.8 | 69.4 | 4.8 | 36 | 2340 |
| chronos2_cross | 20.4 | 0.970 | 0.8 | 3.79 | 82.3 | 65.2 | 5.0 | 36 | 2340 |
| chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 82.7 | 73.0 | 4.6 | 36 | 2340 |
| cal13:chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 66.4 | 57.6 | 4.8 | 36 | 2340 |
| cal13:chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 70.6 | 60.2 | 4.6 | 36 | 2340 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.4 | 1.230 | -4.8 | 4.72 | — | — | 0.0 | 36 | 2340 |
| chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 80.8 | 69.4 | 4.8 | 36 | 2340 |
| chronos2_cross | 20.4 | 0.970 | 0.8 | 3.79 | 82.3 | 65.2 | 5.0 | 36 | 2340 |
| chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 82.7 | 73.0 | 4.6 | 36 | 2340 |
| cal13:chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 66.4 | 57.6 | 4.8 | 36 | 2340 |
| cal13:chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 70.6 | 60.2 | 4.6 | 36 | 2340 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 25.0 / — | 25.7 / — | 25.4 / — | 25.3 / — |
| chronos2 | 15.9 / 83.3 | 19.5 / 80.6 | 21.4 / 80.8 | 21.5 / 80.4 |
| chronos2_cross | 15.6 / 86.1 | 19.3 / 82.6 | 21.0 / 81.9 | 21.4 / 81.6 |
| chronos_bolt_small | 15.7 / 85.0 | 19.8 / 82.0 | 21.6 / 82.8 | 21.8 / 82.6 |
| cal13:chronos2 | 15.9 / 85.6 | 19.5 / 66.3 | 21.4 / 64.7 | 21.5 / 64.0 |
| cal13:chronos_bolt_small | 15.7 / 85.6 | 19.8 / 69.8 | 21.6 / 68.5 | 21.8 / 69.9 |
| *points* | 180 | 540 | 720 | 900 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 21.9 / — | 25.9 / — | 36.2 / — |
| chronos2 | 19.3 / 79.1 | 19.2 / 82.8 | 27.7 / 80.5 |
| chronos2_cross | 19.0 / 76.3 | 18.6 / 85.0 | 28.4 / 85.5 |
| chronos_bolt_small | 19.3 / 82.1 | 19.6 / 84.9 | 28.3 / 81.2 |
| cal13:chronos2 | 19.3 / 66.5 | 19.2 / 66.4 | 27.7 / 66.3 |
| cal13:chronos_bolt_small | 19.3 / 70.5 | 19.6 / 72.4 | 28.3 / 69.0 |
| *points* | 780 | 780 | 780 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| seasonal_naive | 25.4 / — |
| chronos2 | 20.6 / 80.8 |
| chronos2_cross | 20.4 / 82.3 |
| chronos_bolt_small | 20.8 / 82.7 |
| cal13:chronos2 | 20.6 / 66.4 |
| cal13:chronos_bolt_small | 20.8 / 70.6 |
| *points* | 2340 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| seasonal_naive | 25.4 / — |
| chronos2 | 20.6 / 80.8 |
| chronos2_cross | 20.4 / 82.3 |
| chronos_bolt_small | 20.8 / 82.7 |
| cal13:chronos2 | 20.6 / 66.4 |
| cal13:chronos_bolt_small | 20.8 / 70.6 |
| *points* | 2340 |

## Notes

- `seasonal_naive`: same week last year (0.5s)
- `chronos2`: amazon/chronos-2@29ec3766, context 104w (11.0s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (7.9s)
- `chronos_bolt_small`: amazon/chronos-bolt-small@772f3d25, context 104w (3.0s)
- `cal13:chronos2`: amazon/chronos-2@29ec3766, context 104w; band calibrated on 13 in-sample backtests (93.9s)
- `cal13:chronos_bolt_small`: amazon/chronos-bolt-small@772f3d25, context 104w; band calibrated on 13 in-sample backtests (34.3s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
