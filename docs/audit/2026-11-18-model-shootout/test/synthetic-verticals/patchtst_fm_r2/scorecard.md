# synthetic-verticals — short protocol, test split

Horizon 13 weeks. Origins: 2026-06-08, 2026-07-06, 2026-08-03.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split test --models ma13,patchtst_fm_r2 --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\synthetic-verticals\patchtst_fm_r2 --save-rows`

## Same SKU-weeks for every model (7800 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| patchtst_fm_r2 | 37.0 | 0.911 | -11.2 | 3.23 | 81.6 | 123.2 | — | 200 | 7800 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| patchtst_fm_r2 | 37.0 | 0.911 | -11.2 | 3.23 | 81.6 | 123.2 | — | 200 | 7800 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 56.0 / — | 54.1 / — | 56.6 / — | 51.9 / — |
| patchtst_fm_r2 | 34.9 / 79.8 | 35.9 / 82.8 | 35.9 / 82.5 | 38.8 / 80.4 |
| *points* | 600 | 1800 | 2400 | 3000 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 36.6 / — | 100.6 / — | 109.8 / — |
| patchtst_fm_r2 | 31.0 / 79.8 | 53.4 / 82.1 | 55.8 / 82.9 |
| *points* | 2613 | 2574 | 2613 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 41.1 / — | 144.8 / — | 156.1 / — | 32.8 / — |
| patchtst_fm_r2 | 41.8 / 82.4 | 45.8 / 86.8 | 75.7 / 79.6 | 31.5 / 80.0 |
| *points* | 598 | 1729 | 2054 | 3419 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 54.9 / — | 43.4 / — | 59.1 / — |
| patchtst_fm_r2 | 35.7 / 81.6 | 49.0 / 82.2 | 53.7 / 73.1 |
| *points* | 6734 | 962 | 104 |

## Notes

- `ma13`: mean of the last 13 weeks (0.6s)
- `patchtst_fm_r2`: ibm-granite/granite-timeseries-patchtst-fm-r2@b125275f9204d37cbb81fe47b9cf5e08a521e829, CPU batch size 64, independent SKU histories, context 104w (155.4s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
