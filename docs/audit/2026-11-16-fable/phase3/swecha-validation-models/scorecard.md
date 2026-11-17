# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models seasonal_naive,ma4,chronos,chronos_bolt_small,chronos2,chronos2_cross,cal:chronos_bolt_small,cal:chronos2,cal:ma4 --out ../../docs/audit/2026-11-16-fable/phase3/swecha-validation-models`

## Same SKU-weeks for every model (2340 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.4 | 1.230 | -4.8 | 4.72 | — | — | 0.0 | 36 | 2340 |
| ma4 | 27.0 | 1.269 | -1.7 | 5.02 | — | — | -1.6 | 36 | 2340 |
| chronos | 23.3 | 1.092 | -3.0 | 4.34 | 64.3 | 50.3 | 2.1 | 36 | 2340 |
| chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 82.7 | 73.0 | 4.6 | 36 | 2340 |
| chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 80.8 | 69.4 | 4.8 | 36 | 2340 |
| chronos2_cross | 20.4 | 0.970 | 0.8 | 3.79 | 82.3 | 65.2 | 5.0 | 36 | 2340 |
| cal:chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 70.9 | 66.1 | 4.6 | 36 | 2340 |
| cal:chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 70.8 | 67.3 | 4.8 | 36 | 2340 |
| cal:ma4 | 27.0 | 1.269 | -1.7 | 5.02 | 67.5 | 77.9 | -1.6 | 36 | 2340 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.4 | 1.230 | -4.8 | 4.72 | — | — | 0.0 | 36 | 2340 |
| ma4 | 27.0 | 1.269 | -1.7 | 5.02 | — | — | -1.6 | 36 | 2340 |
| chronos | 23.3 | 1.092 | -3.0 | 4.34 | 64.3 | 50.3 | 2.1 | 36 | 2340 |
| chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 82.7 | 73.0 | 4.6 | 36 | 2340 |
| chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 80.8 | 69.4 | 4.8 | 36 | 2340 |
| chronos2_cross | 20.4 | 0.970 | 0.8 | 3.79 | 82.3 | 65.2 | 5.0 | 36 | 2340 |
| cal:chronos_bolt_small | 20.8 | 0.996 | 0.8 | 3.88 | 70.9 | 66.1 | 4.6 | 36 | 2340 |
| cal:chronos2 | 20.6 | 0.985 | 0.6 | 3.84 | 70.8 | 67.3 | 4.8 | 36 | 2340 |
| cal:ma4 | 27.0 | 1.269 | -1.7 | 5.02 | 67.5 | 77.9 | -1.6 | 36 | 2340 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 25.0 / — | 25.7 / — | 25.4 / — | 25.3 / — |
| ma4 | 18.4 / — | 23.0 / — | 28.0 / — | 30.0 / — |
| chronos | 16.8 / 71.7 | 21.2 / 67.8 | 24.0 / 62.8 | 25.3 / 61.9 |
| chronos_bolt_small | 15.7 / 85.0 | 19.8 / 82.0 | 21.6 / 82.8 | 21.8 / 82.6 |
| chronos2 | 15.9 / 83.3 | 19.5 / 80.6 | 21.4 / 80.8 | 21.5 / 80.4 |
| chronos2_cross | 15.6 / 86.1 | 19.3 / 82.6 | 21.0 / 81.9 | 21.4 / 81.6 |
| cal:chronos_bolt_small | 15.7 / 84.4 | 19.8 / 70.2 | 21.6 / 69.9 | 21.8 / 69.3 |
| cal:chronos2 | 15.9 / 82.8 | 19.5 / 70.4 | 21.4 / 70.6 | 21.5 / 68.9 |
| cal:ma4 | 18.4 / 83.9 | 23.0 / 72.0 | 28.0 / 65.3 | 30.0 / 63.2 |
| *points* | 180 | 540 | 720 | 900 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 21.9 / — | 25.9 / — | 36.2 / — |
| ma4 | 26.4 / — | 22.5 / — | 37.6 / — |
| chronos | 23.1 / 54.1 | 20.6 / 70.1 | 29.5 / 68.6 |
| chronos_bolt_small | 19.3 / 82.1 | 19.6 / 84.9 | 28.3 / 81.2 |
| chronos2 | 19.3 / 79.1 | 19.2 / 82.8 | 27.7 / 80.5 |
| chronos2_cross | 19.0 / 76.3 | 18.6 / 85.0 | 28.4 / 85.5 |
| cal:chronos_bolt_small | 19.3 / 72.6 | 19.6 / 71.0 | 28.3 / 69.0 |
| cal:chronos2 | 19.3 / 71.4 | 19.2 / 70.6 | 27.7 / 70.4 |
| cal:ma4 | 26.4 / 67.9 | 22.5 / 74.6 | 37.6 / 59.9 |
| *points* | 780 | 780 | 780 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| seasonal_naive | 25.4 / — |
| ma4 | 27.0 / — |
| chronos | 23.3 / 64.3 |
| chronos_bolt_small | 20.8 / 82.7 |
| chronos2 | 20.6 / 80.8 |
| chronos2_cross | 20.4 / 82.3 |
| cal:chronos_bolt_small | 20.8 / 70.9 |
| cal:chronos2 | 20.6 / 70.8 |
| cal:ma4 | 27.0 / 67.5 |
| *points* | 2340 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| seasonal_naive | 25.4 / — |
| ma4 | 27.0 / — |
| chronos | 23.3 / 64.3 |
| chronos_bolt_small | 20.8 / 82.7 |
| chronos2 | 20.6 / 80.8 |
| chronos2_cross | 20.4 / 82.3 |
| cal:chronos_bolt_small | 20.8 / 70.9 |
| cal:chronos2 | 20.6 / 70.8 |
| cal:ma4 | 27.0 / 67.5 |
| *points* | 2340 |

## Notes

- `seasonal_naive`: same week last year (0.7s)
- `ma4`: mean of the last 4 weeks (0.6s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (140.2s)
- `chronos_bolt_small`: amazon/chronos-bolt-small@772f3d25, context 104w (2.5s)
- `chronos2`: amazon/chronos-2@29ec3766, context 104w (9.1s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (8.0s)
- `cal:chronos_bolt_small`: amazon/chronos-bolt-small@772f3d25, context 104w; band calibrated on 3 in-sample backtests (11.9s)
- `cal:chronos2`: amazon/chronos-2@29ec3766, context 104w; band calibrated on 3 in-sample backtests (37.6s)
- `cal:ma4`: mean of the last 4 weeks; band calibrated on 3 in-sample backtests (2.9s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
