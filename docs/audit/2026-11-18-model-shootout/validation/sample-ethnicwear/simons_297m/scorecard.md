# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --models ma13,simons_297m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\sample-ethnicwear\simons_297m --save-rows --horizon 4 --step 2 --min-train 8 --n-test 2`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| simons_297m | 13.7 | 0.803 | -0.6 | 0.54 | 95.2 | 49.1 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| simons_297m | 13.7 | 0.803 | -0.6 | 0.54 | 95.2 | 49.1 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| ma13 | 14.4 / — | 14.6 / — |
| simons_297m | 13.6 / 93.1 | 13.7 / 95.9 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 13.5 / — | 13.4 / — | 34.2 / — |
| simons_297m | 13.8 / 91.2 | 13.7 / 95.5 | 11.0 / 98.9 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| ma13 | — / — | 13.4 / — |
| simons_297m | — / 100.0 | 13.6 / 94.5 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| ma13 | 14.6 / — |
| simons_297m | 13.7 / 95.2 |
| *points* | 3840 |

## Notes

- `ma13`: mean of the last 13 weeks (0.6s)
- `simons_297m`: abel-lab/Simons-297M@335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a, CPU batch size 64, independent SKU histories, context 104w (45.7s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
