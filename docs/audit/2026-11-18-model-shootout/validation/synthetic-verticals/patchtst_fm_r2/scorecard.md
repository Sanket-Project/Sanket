# synthetic-verticals — short protocol, validation split

Horizon 13 weeks. Origins: 2025-10-20, 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split validation --models ma13,patchtst_fm_r2 --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\synthetic-verticals\patchtst_fm_r2 --save-rows`

## Same SKU-weeks for every model (15106 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 1.149 | 14.4 | 4.21 | — | — | — | 199 | 15106 |
| patchtst_fm_r2 | 38.6 | 0.688 | -10.3 | 3.11 | 81.1 | 124.1 | — | 199 | 15106 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.5 | 1.157 | 14.4 | 4.31 | — | — | — | 199 | 15288 |
| patchtst_fm_r2 | 38.6 | 0.688 | -10.3 | 3.11 | 81.1 | 124.1 | — | 199 | 15106 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 49.9 / — | 50.7 / — | 51.9 / — | 53.9 / — |
| patchtst_fm_r2 | 36.6 / 81.2 | 36.9 / 82.7 | 38.6 / 81.8 | 40.2 / 79.7 |
| *points* | 1162 | 3486 | 4648 | 5810 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 38.5 / — | 89.9 / — | 121.9 / — |
| patchtst_fm_r2 | 31.2 / 80.0 | 54.4 / 81.8 | 90.9 / 81.5 |
| *points* | 4901 | 5083 | 5122 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 45.5 / — | 257.7 / — | 145.8 / — | 36.3 / — |
| patchtst_fm_r2 | 37.2 / 85.5 | 73.5 / 85.4 | 93.7 / 79.1 | 32.2 / 79.5 |
| *points* | 598 | 3796 | 3809 | 6903 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 52.1 / — | 48.9 / — | 69.6 / — |
| patchtst_fm_r2 | 35.5 / 81.5 | 43.2 / 80.5 | 65.5 / 78.2 |
| *points* | 11050 | 3575 | 481 |

## Notes

- `ma13`: mean of the last 13 weeks (0.8s)
- `patchtst_fm_r2`: ibm-granite/granite-timeseries-patchtst-fm-r2@b125275f9204d37cbb81fe47b9cf5e08a521e829, CPU batch size 64, independent SKU histories, context 104w (296.7s)
- `ma13` left out {'insufficient_history': 21} (series × origins)
- `patchtst_fm_r2` left out {'insufficient_history': 35} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
