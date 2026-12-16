# sample-ethnicwear — short protocol, test split

Horizon 4 weeks. Origins: 2026-09-21, 2026-10-05.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split test --models ma13,timestral_209m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\sample-ethnicwear\timestral_209m --save-rows --horizon 4 --step 2 --min-train 8 --n-test 2`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 13.3 | 1.224 | 1.0 | 0.52 | — | — | — | 480 | 3840 |
| timestral_209m | 13.1 | 0.830 | 0.5 | 0.52 | 87.2 | 43.3 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 13.3 | 1.224 | 1.0 | 0.52 | — | — | — | 480 | 3840 |
| timestral_209m | 13.1 | 0.830 | 0.5 | 0.52 | 87.2 | 43.3 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| ma13 | 13.5 / — | 13.2 / — |
| timestral_209m | 13.4 / 83.9 | 13.0 / 88.3 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 12.5 / — | 13.6 / — | 22.4 / — |
| timestral_209m | 12.9 / 85.2 | 14.0 / 82.9 | 11.0 / 93.4 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| ma13 | — / — | 12.7 / — |
| timestral_209m | — / 100.0 | 13.1 / 85.4 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| ma13 | 13.3 / — |
| timestral_209m | 13.1 / 87.2 |
| *points* | 3840 |

## Notes

- `ma13`: mean of the last 13 weeks (0.4s)
- `timestral_209m`: mistralai/Timestral-209M@9874d252ab0aae16f7f7c999f98f98d6ad7d8365, CPU batch size 64, independent SKU histories, context 104w (21.8s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
