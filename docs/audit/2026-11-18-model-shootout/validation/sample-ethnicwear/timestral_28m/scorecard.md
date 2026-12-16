# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --models ma13,timestral_28m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\sample-ethnicwear\timestral_28m --save-rows --horizon 4 --step 2 --min-train 8 --n-test 2`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| timestral_28m | 14.3 | 0.915 | -0.4 | 0.57 | 88.4 | 51.2 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| timestral_28m | 14.3 | 0.915 | -0.4 | 0.57 | 88.4 | 51.2 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| ma13 | 14.4 / — | 14.6 / — |
| timestral_28m | 14.3 / 84.5 | 14.3 / 89.7 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 13.5 / — | 13.4 / — | 34.2 / — |
| timestral_28m | 14.4 / 86.6 | 14.2 / 85.3 | 12.9 / 93.2 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| ma13 | — / — | 13.4 / — |
| timestral_28m | — / 99.6 | 14.2 / 86.8 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| ma13 | 14.6 / — |
| timestral_28m | 14.3 / 88.4 |
| *points* | 3840 |

## Notes

- `ma13`: mean of the last 13 weeks (0.5s)
- `timestral_28m`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, CPU batch size 64, independent SKU histories, context 104w (3.6s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
