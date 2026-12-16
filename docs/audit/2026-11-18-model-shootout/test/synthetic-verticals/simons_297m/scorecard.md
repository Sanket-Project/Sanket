# synthetic-verticals — short protocol, test split

Horizon 13 weeks. Origins: 2026-06-08, 2026-07-06, 2026-08-03.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split test --models ma13,simons_297m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\synthetic-verticals\simons_297m --save-rows`

## Same SKU-weeks for every model (7800 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| simons_297m | 37.5 | 0.936 | -12.2 | 3.27 | 88.9 | 138.6 | — | 200 | 7800 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| simons_297m | 37.5 | 0.936 | -12.2 | 3.27 | 88.9 | 138.6 | — | 200 | 7800 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 56.0 / — | 54.1 / — | 56.6 / — | 51.9 / — |
| simons_297m | 35.3 / 85.7 | 36.1 / 89.3 | 35.3 / 90.7 | 40.0 / 87.9 |
| *points* | 600 | 1800 | 2400 | 3000 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 36.6 / — | 100.6 / — | 109.8 / — |
| simons_297m | 31.5 / 83.5 | 53.7 / 91.6 | 56.2 / 91.7 |
| *points* | 2613 | 2574 | 2613 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 41.1 / — | 144.8 / — | 156.1 / — | 32.8 / — |
| simons_297m | 41.3 / 89.8 | 50.8 / 91.3 | 75.6 / 94.2 | 31.5 / 84.4 |
| *points* | 598 | 1729 | 2054 | 3419 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 54.9 / — | 43.4 / — | 59.1 / — |
| simons_297m | 36.7 / 88.6 | 41.4 / 91.1 | 59.4 / 90.4 |
| *points* | 6734 | 962 | 104 |

## Notes

- `ma13`: mean of the last 13 weeks (0.6s)
- `simons_297m`: abel-lab/Simons-297M@335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a, CPU batch size 64, independent SKU histories, context 104w (57.7s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
