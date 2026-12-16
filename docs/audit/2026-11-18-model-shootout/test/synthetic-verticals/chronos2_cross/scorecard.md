# synthetic-verticals — short protocol, test split

Horizon 13 weeks. Origins: 2026-06-08, 2026-07-06, 2026-08-03.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split test --models ma13,chronos2_cross --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\synthetic-verticals\chronos2_cross --save-rows`

## Same SKU-weeks for every model (7800 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| chronos2_cross | 36.2 | 0.876 | -9.1 | 3.16 | 73.5 | 121.3 | — | 200 | 7800 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| chronos2_cross | 36.2 | 0.876 | -9.1 | 3.16 | 73.5 | 121.3 | — | 200 | 7800 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 56.0 / — | 54.1 / — | 56.6 / — | 51.9 / — |
| chronos2_cross | 35.2 / 68.3 | 36.0 / 74.5 | 35.8 / 73.5 | 36.8 / 74.0 |
| *points* | 600 | 1800 | 2400 | 3000 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 36.6 / — | 100.6 / — | 109.8 / — |
| chronos2_cross | 30.1 / 77.6 | 54.4 / 71.4 | 51.9 / 71.5 |
| *points* | 2613 | 2574 | 2613 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 41.1 / — | 144.8 / — | 156.1 / — | 32.8 / — |
| chronos2_cross | 44.4 / 83.3 | 44.4 / 75.6 | 72.9 / 61.0 | 30.8 / 78.3 |
| *points* | 598 | 1729 | 2054 | 3419 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 54.9 / — | 43.4 / — | 59.1 / — |
| chronos2_cross | 34.3 / 72.0 | 52.9 / 83.5 | 58.2 / 80.8 |
| *points* | 6734 | 962 | 104 |

## Notes

- `ma13`: mean of the last 13 weeks (0.6s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (19.3s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
