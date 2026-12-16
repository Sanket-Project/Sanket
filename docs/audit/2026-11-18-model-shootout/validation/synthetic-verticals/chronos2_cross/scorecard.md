# synthetic-verticals — short protocol, validation split

Horizon 13 weeks. Origins: 2025-10-20, 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split validation --models ma13,chronos2_cross --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\synthetic-verticals\chronos2_cross --save-rows`

## Same SKU-weeks for every model (15106 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 1.149 | 14.4 | 4.21 | — | — | — | 199 | 15106 |
| chronos2_cross | 37.8 | 0.670 | -9.5 | 3.05 | 75.3 | 124.5 | — | 199 | 15106 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.5 | 1.157 | 14.4 | 4.31 | — | — | — | 199 | 15288 |
| chronos2_cross | 37.8 | 0.670 | -9.5 | 3.05 | 75.3 | 124.5 | — | 199 | 15106 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 49.9 / — | 50.7 / — | 51.9 / — | 53.9 / — |
| chronos2_cross | 35.7 / 73.6 | 36.3 / 75.8 | 37.7 / 75.9 | 39.2 / 75.0 |
| *points* | 1162 | 3486 | 4648 | 5810 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 38.5 / — | 89.9 / — | 121.9 / — |
| chronos2_cross | 30.4 / 80.3 | 53.3 / 79.4 | 89.4 / 66.6 |
| *points* | 4901 | 5083 | 5122 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 45.5 / — | 257.7 / — | 145.8 / — | 36.3 / — |
| chronos2_cross | 36.2 / 87.5 | 71.0 / 76.6 | 93.2 / 63.6 | 31.4 / 80.1 |
| *points* | 598 | 3796 | 3809 | 6903 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 52.1 / — | 48.9 / — | 69.6 / — |
| chronos2_cross | 35.1 / 74.2 | 41.1 / 77.5 | 62.7 / 85.7 |
| *points* | 11050 | 3575 | 481 |

## Notes

- `ma13`: mean of the last 13 weeks (1.0s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (31.3s)
- `ma13` left out {'insufficient_history': 21} (series × origins)
- `chronos2_cross` left out {'insufficient_history': 35} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
