# swecha-demo — long protocol, validation split

Horizon 26 weeks. Origins: 2025-11-03, 2026-05-04.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --protocol long --horizon 26 --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-long26`

## Same SKU-weeks for every model (1872 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 28.8 | 1.444 | 8.3 | 5.50 | — | — | -3.4 | 36 | 1872 |
| ma4 | 26.2 | 1.300 | 10.5 | 5.00 | — | — | -0.8 | 36 | 1872 |
| ma13 | 22.2 | 1.086 | 0.6 | 4.24 | — | — | 3.2 | 36 | 1872 |
| seasonal_naive | 25.4 | 1.268 | -4.8 | 4.85 | — | — | 0.0 | 36 | 1872 |
| chronos | 22.0 | 1.090 | -3.4 | 4.20 | 66.1 | 51.3 | 3.4 | 36 | 1872 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 28.8 | 1.444 | 8.3 | 5.50 | — | — | -3.4 | 36 | 1872 |
| ma4 | 26.2 | 1.300 | 10.5 | 5.00 | — | — | -0.8 | 36 | 1872 |
| ma13 | 22.2 | 1.086 | 0.6 | 4.24 | — | — | 3.2 | 36 | 1872 |
| seasonal_naive | 25.4 | 1.268 | -4.8 | 4.85 | — | — | 0.0 | 36 | 1872 |
| chronos | 22.0 | 1.090 | -3.4 | 4.20 | 66.1 | 51.3 | 3.4 | 36 | 1872 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 | 14-26 |
| --- | --- | --- | --- | --- | --- |
| last_value | 18.2 / — | 18.1 / — | 30.2 / — | 29.9 / — | 31.5 / — |
| ma4 | 13.0 / — | 14.5 / — | 27.6 / — | 28.3 / — | 28.9 / — |
| ma13 | 15.8 / — | 15.5 / — | 23.5 / — | 22.2 / — | 24.0 / — |
| seasonal_naive | 29.1 / — | 24.9 / — | 25.4 / — | 26.6 / — | 24.8 / — |
| chronos | 14.9 / 75.0 | 16.5 / 69.4 | 25.3 / 59.4 | 22.4 / 68.1 | 22.8 / 66.0 |
| *points* | 72 | 216 | 288 | 360 | 936 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 24.7 / — | 25.9 / — | 49.0 / — |
| ma4 | 23.2 / — | 23.6 / — | 42.0 / — |
| ma13 | 20.5 / — | 20.7 / — | 31.3 / — |
| seasonal_naive | 21.6 / — | 25.9 / — | 37.9 / — |
| chronos | 19.6 / 60.6 | 21.1 / 70.2 | 32.3 / 67.6 |
| *points* | 624 | 624 | 624 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| last_value | 28.8 / — |
| ma4 | 26.2 / — |
| ma13 | 22.2 / — |
| seasonal_naive | 25.4 / — |
| chronos | 22.0 / 66.1 |
| *points* | 1872 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| last_value | 28.8 / — |
| ma4 | 26.2 / — |
| ma13 | 22.2 / — |
| seasonal_naive | 25.4 / — |
| chronos | 22.0 / 66.1 |
| *points* | 1872 |

## Notes

- `last_value`: last complete week, repeated (0.2s)
- `ma4`: mean of the last 4 weeks (0.2s)
- `ma13`: mean of the last 13 weeks (0.2s)
- `seasonal_naive`: same week last year (0.2s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (128.9s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
