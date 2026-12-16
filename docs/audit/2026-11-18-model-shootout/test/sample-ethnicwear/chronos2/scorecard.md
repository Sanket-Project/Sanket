# sample-ethnicwear — short protocol, test split

Horizon 4 weeks. Origins: 2026-09-21, 2026-10-05.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split test --models ma13,chronos2 --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\sample-ethnicwear\chronos2 --save-rows --horizon 4 --step 2 --min-train 8 --n-test 2`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 13.3 | 1.224 | 1.0 | 0.52 | — | — | — | 480 | 3840 |
| chronos2 | 13.5 | 0.810 | -0.6 | 0.53 | 90.8 | 50.1 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 13.3 | 1.224 | 1.0 | 0.52 | — | — | — | 480 | 3840 |
| chronos2 | 13.5 | 0.810 | -0.6 | 0.53 | 90.8 | 50.1 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| ma13 | 13.5 / — | 13.2 / — |
| chronos2 | 14.0 / 86.5 | 13.4 / 92.3 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 12.5 / — | 13.6 / — | 22.4 / — |
| chronos2 | 13.4 / 90.5 | 14.4 / 88.0 | 10.9 / 93.9 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| ma13 | — / — | 12.7 / — |
| chronos2 | — / 99.6 | 13.5 / 89.6 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| ma13 | 13.3 / — |
| chronos2 | 13.5 / 90.8 |
| *points* | 3840 |

## Notes

- `ma13`: mean of the last 13 weeks (0.5s)
- `chronos2`: amazon/chronos-2@29ec3766, context 104w (8.8s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
