# synthetic-verticals — short protocol, validation split

Horizon 13 weeks. Origins: 2025-10-20, 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 200 series, 156 weeks, sha256 `9ff746d2c131`. seeded synthetic, five verticals x 40 SKUs, seed=20261118, generator in synthetic_verticals.py
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset synthetic-verticals --split validation --models ma13,timestral_28m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\synthetic-verticals\timestral_28m --save-rows`

## Same SKU-weeks for every model (15106 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 1.149 | 14.4 | 4.21 | — | — | — | 199 | 15106 |
| timestral_28m | 37.9 | 0.673 | -8.9 | 3.06 | 86.5 | 135.1 | — | 199 | 15106 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.5 | 1.157 | 14.4 | 4.31 | — | — | — | 199 | 15288 |
| timestral_28m | 37.9 | 0.673 | -8.9 | 3.06 | 86.5 | 135.1 | — | 199 | 15106 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 49.9 / — | 50.7 / — | 51.9 / — | 53.9 / — |
| timestral_28m | 36.7 / 84.9 | 36.9 / 85.0 | 38.0 / 86.9 | 38.8 / 87.4 |
| *points* | 1162 | 3486 | 4648 | 5810 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 38.5 / — | 89.9 / — | 121.9 / — |
| timestral_28m | 30.7 / 84.1 | 52.8 / 87.4 | 89.4 / 87.8 |
| *points* | 4901 | 5083 | 5122 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 45.5 / — | 257.7 / — | 145.8 / — | 36.3 / — |
| timestral_28m | 34.8 / 93.3 | 70.9 / 89.5 | 93.5 / 86.6 | 31.6 / 84.1 |
| *points* | 598 | 3796 | 3809 | 6903 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 52.1 / — | 48.9 / — | 69.6 / — |
| timestral_28m | 35.7 / 85.6 | 39.7 / 88.8 | 64.2 / 89.4 |
| *points* | 11050 | 3575 | 481 |

## Notes

- `ma13`: mean of the last 13 weeks (0.8s)
- `timestral_28m`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, CPU batch size 64, independent SKU histories, context 104w (9.3s)
- `ma13` left out {'insufficient_history': 21} (series × origins)
- `timestral_28m` left out {'insufficient_history': 35} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
