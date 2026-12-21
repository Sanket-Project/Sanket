# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `371e76b3d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-validation`

## Same SKU-weeks for every model (2340 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 26.6 | 1.276 | -2.8 | 4.96 | — | — | -1.3 | 36 | 2340 |
| ma4 | 27.0 | 1.269 | -1.7 | 5.02 | — | — | -1.6 | 36 | 2340 |
| ma13 | 28.0 | 1.307 | 0.3 | 5.21 | — | — | -2.6 | 36 | 2340 |
| seasonal_naive | 25.4 | 1.230 | -4.8 | 4.72 | — | — | 0.0 | 36 | 2340 |
| chronos | 23.3 | 1.092 | -3.0 | 4.34 | 64.3 | 50.3 | 2.1 | 36 | 2340 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 26.6 | 1.276 | -2.8 | 4.96 | — | — | -1.3 | 36 | 2340 |
| ma4 | 27.0 | 1.269 | -1.7 | 5.02 | — | — | -1.6 | 36 | 2340 |
| ma13 | 28.0 | 1.307 | 0.3 | 5.21 | — | — | -2.6 | 36 | 2340 |
| seasonal_naive | 25.4 | 1.230 | -4.8 | 4.72 | — | — | 0.0 | 36 | 2340 |
| chronos | 23.3 | 1.092 | -3.0 | 4.34 | 64.3 | 50.3 | 2.1 | 36 | 2340 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| last_value | 17.5 / — | 23.1 / — | 27.4 / — | 29.8 / — |
| ma4 | 18.4 / — | 23.0 / — | 28.0 / — | 30.0 / — |
| ma13 | 21.7 / — | 26.7 / — | 29.0 / — | 29.2 / — |
| seasonal_naive | 25.0 / — | 25.7 / — | 25.4 / — | 25.3 / — |
| chronos | 16.8 / 71.7 | 21.2 / 67.8 | 24.0 / 62.8 | 25.3 / 61.9 |
| *points* | 180 | 540 | 720 | 900 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 24.5 / — | 24.5 / — | 38.1 / — |
| ma4 | 26.4 / — | 22.5 / — | 37.6 / — |
| ma13 | 28.3 / — | 22.3 / — | 38.2 / — |
| seasonal_naive | 21.9 / — | 25.9 / — | 36.2 / — |
| chronos | 23.1 / 54.1 | 20.6 / 70.1 | 29.5 / 68.6 |
| *points* | 780 | 780 | 780 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| last_value | 26.6 / — |
| ma4 | 27.0 / — |
| ma13 | 28.0 / — |
| seasonal_naive | 25.4 / — |
| chronos | 23.3 / 64.3 |
| *points* | 2340 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| last_value | 26.6 / — |
| ma4 | 27.0 / — |
| ma13 | 28.0 / — |
| seasonal_naive | 25.4 / — |
| chronos | 23.3 / 64.3 |
| *points* | 2340 |

## Notes

- `last_value`: last complete week, repeated (0.1s)
- `ma4`: mean of the last 4 weeks (0.1s)
- `ma13`: mean of the last 13 weeks (0.2s)
- `seasonal_naive`: same week last year (0.1s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (114.2s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
