# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `baeca32e4a` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --max-validation-origins 2 --models seasonal_naive,zoo:croston,zoo:chronos --out ../../docs/audit/2026-11-18-model-upgrade/phase2/swecha-repaired-wrappers`

## Same SKU-weeks for every model (936 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | — | — | 0.0 | 36 | 936 |
| zoo:croston | 27.6 | 1.308 | -14.9 | 5.51 | 71.9 | 60.7 | -2.4 | 36 | 936 |
| zoo:chronos | 17.4 | 0.879 | -1.9 | 3.47 | 83.4 | 57.8 | 7.8 | 36 | 936 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | — | — | 0.0 | 36 | 936 |
| zoo:croston | 27.6 | 1.308 | -14.9 | 5.51 | 71.9 | 60.7 | -2.4 | 36 | 936 |
| zoo:chronos | 17.4 | 0.879 | -1.9 | 3.47 | 83.4 | 57.8 | 7.8 | 36 | 936 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 23.6 / — | 26.3 / — | 24.7 / — | 25.3 / — |
| zoo:croston | 21.0 / 83.3 | 26.1 / 75.0 | 28.6 / 70.8 | 28.8 / 68.6 |
| zoo:chronos | 13.4 / 90.3 | 18.2 / 80.6 | 18.1 / 81.6 | 17.1 / 85.3 |
| *points* | 72 | 216 | 288 | 360 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 22.1 / — | 26.6 / — | 34.5 / — |
| zoo:croston | 29.5 / 51.9 | 22.3 / 78.2 | 30.6 / 85.6 |
| zoo:chronos | 15.8 / 75.6 | 17.5 / 86.5 | 23.1 / 88.1 |
| *points* | 312 | 312 | 312 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| seasonal_naive | 25.2 / — |
| zoo:croston | 27.6 / 71.9 |
| zoo:chronos | 17.4 / 83.4 |
| *points* | 936 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| seasonal_naive | 25.2 / — |
| zoo:croston | 27.6 / 71.9 |
| zoo:chronos | 17.4 / 83.4 |
| *points* | 936 |

## Notes

- `seasonal_naive`: same week last year (0.2s)
- `zoo:croston`: registered wrapper, default parameters (71.1s)
- `zoo:chronos`: registered wrapper, default parameters (7.7s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
