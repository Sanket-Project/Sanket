# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --models ma13,chronos2_cross --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\sample-ethnicwear\chronos2_cross --save-rows --horizon 4 --step 2 --min-train 8 --n-test 2`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| chronos2_cross | 14.2 | 0.896 | -1.2 | 0.57 | 92.4 | 59.7 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| chronos2_cross | 14.2 | 0.896 | -1.2 | 0.57 | 92.4 | 59.7 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| ma13 | 14.4 / — | 14.6 / — |
| chronos2_cross | 14.2 / 88.0 | 14.3 / 93.8 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 13.5 / — | 13.4 / — | 34.2 / — |
| chronos2_cross | 14.3 / 91.0 | 14.5 / 89.5 | 12.2 / 96.6 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| ma13 | — / — | 13.4 / — |
| chronos2_cross | — / 100.0 | 14.2 / 91.3 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| ma13 | 14.6 / — |
| chronos2_cross | 14.2 / 92.4 |
| *points* | 3840 |

## Notes

- `ma13`: mean of the last 13 weeks (0.5s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (9.1s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
