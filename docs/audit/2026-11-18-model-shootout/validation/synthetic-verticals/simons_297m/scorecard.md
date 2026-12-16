# synthetic-verticals — short protocol, validation split

Horizon 13 weeks. Origins: 2025-10-20, 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split validation --models ma13,simons_297m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\synthetic-verticals\simons_297m --save-rows`

## Same SKU-weeks for every model (15106 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 1.149 | 14.4 | 4.21 | — | — | — | 199 | 15106 |
| simons_297m | 38.4 | 0.686 | -9.2 | 3.10 | 89.9 | 139.4 | — | 199 | 15106 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.5 | 1.157 | 14.4 | 4.31 | — | — | — | 199 | 15288 |
| simons_297m | 38.4 | 0.686 | -9.2 | 3.10 | 89.9 | 139.4 | — | 199 | 15106 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 49.9 / — | 50.7 / — | 51.9 / — | 53.9 / — |
| simons_297m | 37.0 / 87.6 | 37.1 / 89.1 | 38.3 / 90.3 | 39.6 / 90.4 |
| *points* | 1162 | 3486 | 4648 | 5810 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 38.5 / — | 89.9 / — | 121.9 / — |
| simons_297m | 31.0 / 85.0 | 53.6 / 91.3 | 91.4 / 93.1 |
| *points* | 4901 | 5083 | 5122 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 45.5 / — | 257.7 / — | 145.8 / — | 36.3 / — |
| simons_297m | 36.2 / 92.8 | 74.3 / 95.2 | 94.6 / 92.7 | 31.9 / 85.1 |
| *points* | 598 | 3796 | 3809 | 6903 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 52.1 / — | 48.9 / — | 69.6 / — |
| simons_297m | 36.2 / 89.8 | 40.2 / 90.3 | 63.8 / 87.9 |
| *points* | 11050 | 3575 | 481 |

## Notes

- `ma13`: mean of the last 13 weeks (0.8s)
- `simons_297m`: abel-lab/Simons-297M@335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a, CPU batch size 64, independent SKU histories, context 104w (113.4s)
- `ma13` left out {'insufficient_history': 21} (series × origins)
- `simons_297m` left out {'insufficient_history': 35} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
