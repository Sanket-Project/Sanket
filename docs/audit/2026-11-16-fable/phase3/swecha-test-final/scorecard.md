# swecha-demo — short protocol, test split

Horizon 13 weeks. Origins: 2026-06-08, 2026-07-06, 2026-08-03.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split test --models last_value,ma4,ma13,seasonal_naive,chronos,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/swecha-test-final`

## Same SKU-weeks for every model (1404 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 23.7 | 1.174 | -5.3 | 4.54 | — | — | 1.8 | 36 | 1404 |
| ma4 | 22.1 | 1.097 | 0.5 | 4.23 | — | — | 3.4 | 36 | 1404 |
| ma13 | 22.6 | 1.106 | 3.4 | 4.33 | — | — | 2.9 | 36 | 1404 |
| seasonal_naive | 25.4 | 1.282 | -5.1 | 4.88 | — | — | 0.0 | 36 | 1404 |
| chronos | 19.9 | 0.996 | -6.9 | 3.81 | 66.5 | 46.2 | 5.6 | 36 | 1404 |
| chronos2_cross | 17.8 | 0.893 | -0.9 | 3.41 | 79.1 | 55.4 | 7.6 | 36 | 1404 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 23.7 | 1.174 | -5.3 | 4.54 | — | — | 1.8 | 36 | 1404 |
| ma4 | 22.1 | 1.097 | 0.5 | 4.23 | — | — | 3.4 | 36 | 1404 |
| ma13 | 22.6 | 1.106 | 3.4 | 4.33 | — | — | 2.9 | 36 | 1404 |
| seasonal_naive | 25.4 | 1.282 | -5.1 | 4.88 | — | — | 0.0 | 36 | 1404 |
| chronos | 19.9 | 0.996 | -6.9 | 3.81 | 66.5 | 46.2 | 5.6 | 36 | 1404 |
| chronos2_cross | 17.8 | 0.893 | -0.9 | 3.41 | 79.1 | 55.4 | 7.6 | 36 | 1404 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| last_value | 20.6 / — | 21.0 / — | 22.3 / — | 26.8 / — |
| ma4 | 19.1 / — | 20.2 / — | 21.2 / — | 24.4 / — |
| ma13 | 18.0 / — | 20.9 / — | 22.2 / — | 24.7 / — |
| seasonal_naive | 27.2 / — | 26.2 / — | 26.2 / — | 24.1 / — |
| chronos | 17.4 / 66.7 | 18.5 / 68.5 | 18.8 / 68.8 | 21.9 / 63.3 |
| chronos2_cross | 16.8 / 75.0 | 18.4 / 76.5 | 17.8 / 80.1 | 17.7 / 80.6 |
| *points* | 108 | 324 | 432 | 540 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 20.6 / — | 23.5 / — | 36.7 / — |
| ma4 | 19.5 / — | 21.8 / — | 33.4 / — |
| ma13 | 20.8 / — | 20.7 / — | 34.2 / — |
| seasonal_naive | 20.5 / — | 26.4 / — | 43.7 / — |
| chronos | 16.8 / 62.2 | 20.5 / 67.5 | 31.1 / 69.7 |
| chronos2_cross | 15.2 / 79.1 | 18.2 / 78.0 | 27.6 / 80.1 |
| *points* | 468 | 468 | 468 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| last_value | 23.7 / — |
| ma4 | 22.1 / — |
| ma13 | 22.6 / — |
| seasonal_naive | 25.4 / — |
| chronos | 19.9 / 66.5 |
| chronos2_cross | 17.8 / 79.1 |
| *points* | 1404 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| last_value | 23.7 / — |
| ma4 | 22.1 / — |
| ma13 | 22.6 / — |
| seasonal_naive | 25.4 / — |
| chronos | 19.9 / 66.5 |
| chronos2_cross | 17.8 / 79.1 |
| *points* | 1404 |

## Notes

- `last_value`: last complete week, repeated (0.2s)
- `ma4`: mean of the last 4 weeks (0.2s)
- `ma13`: mean of the last 13 weeks (0.2s)
- `seasonal_naive`: same week last year (0.2s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (69.4s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (6.0s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
