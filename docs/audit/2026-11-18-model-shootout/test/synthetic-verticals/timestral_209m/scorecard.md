# synthetic-verticals — short protocol, test split

Horizon 13 weeks. Origins: 2026-06-08, 2026-07-06, 2026-08-03.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split test --models ma13,timestral_209m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\synthetic-verticals\timestral_209m --save-rows`

## Same SKU-weeks for every model (7800 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| timestral_209m | 36.1 | 0.890 | -11.3 | 3.15 | 86.4 | 128.6 | — | 200 | 7800 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 54.0 | 1.833 | -1.3 | 4.72 | — | — | — | 200 | 7800 |
| timestral_209m | 36.1 | 0.890 | -11.3 | 3.15 | 86.4 | 128.6 | — | 200 | 7800 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 56.0 / — | 54.1 / — | 56.6 / — | 51.9 / — |
| timestral_209m | 35.3 / 82.0 | 35.4 / 85.9 | 34.9 / 87.7 | 37.4 / 86.4 |
| *points* | 600 | 1800 | 2400 | 3000 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 36.6 / — | 100.6 / — | 109.8 / — |
| timestral_209m | 30.0 / 82.8 | 52.7 / 89.3 | 55.1 / 87.0 |
| *points* | 2613 | 2574 | 2613 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 41.1 / — | 144.8 / — | 156.1 / — | 32.8 / — |
| timestral_209m | 41.1 / 86.6 | 45.4 / 88.5 | 75.2 / 90.4 | 30.4 / 82.9 |
| *points* | 598 | 1729 | 2054 | 3419 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 54.9 / — | 43.4 / — | 59.1 / — |
| timestral_209m | 35.2 / 85.9 | 41.0 / 89.6 | 59.2 / 89.4 |
| *points* | 6734 | 962 | 104 |

## Notes

- `ma13`: mean of the last 13 weeks (0.4s)
- `timestral_209m`: mistralai/Timestral-209M@9874d252ab0aae16f7f7c999f98f98d6ad7d8365, CPU batch size 64, independent SKU histories, context 104w (30.0s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
