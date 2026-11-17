# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --max-validation-origins 2 --models seasonal_naive,zoo:ets --out ../../docs/audit/2026-11-16-fable/swecha-demo-zoo/ets`

## Same SKU-weeks for every model (936 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | — | — | 0.0 | 36 | 936 |
| zoo:ets | 23.4 | 1.173 | -9.7 | 4.66 | 76.2 | 64.9 | 1.8 | 36 | 936 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | — | — | 0.0 | 36 | 936 |
| zoo:ets | 23.4 | 1.173 | -9.7 | 4.66 | 76.2 | 64.9 | 1.8 | 36 | 936 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 23.6 / — | 26.3 / — | 24.7 / — | 25.3 / — |
| zoo:ets | 15.4 / 86.1 | 20.6 / 75.0 | 24.6 / 72.6 | 25.4 / 77.8 |
| *points* | 72 | 216 | 288 | 360 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 22.1 / — | 26.6 / — | 34.5 / — |
| zoo:ets | 21.9 / 72.4 | 23.0 / 75.3 | 29.4 / 80.8 |
| *points* | 312 | 312 | 312 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| seasonal_naive | 25.2 / — |
| zoo:ets | 23.4 / 76.2 |
| *points* | 936 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| seasonal_naive | 25.2 / — |
| zoo:ets | 23.4 / 76.2 |
| *points* | 936 |

## Notes

- `seasonal_naive`: same week last year (0.1s)
- `zoo:ets`: registered wrapper, default parameters (138.0s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
