# swecha-demo — long protocol, validation split

Horizon 52 weeks. Origins: 2025-11-03.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --protocol long --horizon 52 --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-long52`

## Same SKU-weeks for every model (1872 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 33.1 | 1.682 | 9.3 | 6.33 | — | — | -7.8 | 36 | 1872 |
| ma4 | 29.6 | 1.507 | 11.9 | 5.65 | — | — | -4.2 | 36 | 1872 |
| ma13 | 25.0 | 1.225 | -0.2 | 4.77 | — | — | 0.4 | 36 | 1872 |
| seasonal_naive | 25.4 | 1.268 | -4.8 | 4.85 | — | — | 0.0 | 36 | 1872 |
| chronos | 23.8 | 1.195 | -1.8 | 4.55 | 63.2 | 55.8 | 1.6 | 36 | 1872 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 33.1 | 1.682 | 9.3 | 6.33 | — | — | -7.8 | 36 | 1872 |
| ma4 | 29.6 | 1.507 | 11.9 | 5.65 | — | — | -4.2 | 36 | 1872 |
| ma13 | 25.0 | 1.225 | -0.2 | 4.77 | — | — | 0.4 | 36 | 1872 |
| seasonal_naive | 25.4 | 1.268 | -4.8 | 4.85 | — | — | 0.0 | 36 | 1872 |
| chronos | 23.8 | 1.195 | -1.8 | 4.55 | 63.2 | 55.8 | 1.6 | 36 | 1872 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 | 14-26 | 27-52 |
| --- | --- | --- | --- | --- | --- | --- |
| last_value | 20.5 / — | 19.2 / — | 36.9 / — | 34.3 / — | 34.6 / — | 34.0 / — |
| ma4 | 13.3 / — | 13.5 / — | 36.5 / — | 33.6 / — | 31.2 / — | 29.9 / — |
| ma13 | 15.8 / — | 16.1 / — | 28.7 / — | 26.0 / — | 25.1 / — | 25.7 / — |
| seasonal_naive | 30.7 / — | 25.7 / — | 24.3 / — | 26.0 / — | 25.2 / — | 25.3 / — |
| chronos | 15.6 / 66.7 | 17.7 / 66.7 | 28.0 / 56.2 | 25.1 / 66.1 | 22.8 / 66.7 | 24.6 / 61.4 |
| *points* | 36 | 108 | 144 | 180 | 468 | 936 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 26.9 / — | 29.2 / — | 63.5 / — |
| ma4 | 23.8 / — | 27.1 / — | 55.5 / — |
| ma13 | 22.2 / — | 22.9 / — | 38.9 / — |
| seasonal_naive | 21.6 / — | 26.0 / — | 38.2 / — |
| chronos | 20.3 / 61.9 | 22.6 / 68.3 | 38.9 / 59.5 |
| *points* | 624 | 624 | 624 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| last_value | 33.1 / — |
| ma4 | 29.6 / — |
| ma13 | 25.0 / — |
| seasonal_naive | 25.4 / — |
| chronos | 23.8 / 63.2 |
| *points* | 1872 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| last_value | 33.1 / — |
| ma4 | 29.6 / — |
| ma13 | 25.0 / — |
| seasonal_naive | 25.4 / — |
| chronos | 23.8 / 63.2 |
| *points* | 1872 |

## Notes

- `last_value`: last complete week, repeated (0.4s)
- `ma4`: mean of the last 4 weeks (0.3s)
- `ma13`: mean of the last 13 weeks (0.4s)
- `seasonal_naive`: same week last year (0.3s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (181.2s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
