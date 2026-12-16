# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models ma13,simons_297m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\m5-weekly\simons_297m --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77935 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.1 | 0.852 | -10.9 | 2.37 | — | — | — | 1999 | 77935 |
| simons_297m | 48.4 | 0.796 | -15.6 | 2.20 | 88.5 | 154.7 | — | 1999 | 77935 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | — | 2000 | 77987 |
| simons_297m | 48.4 | 0.796 | -15.6 | 2.20 | 88.5 | 154.7 | — | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 46.8 / — | 49.4 / — | 52.4 / — | 54.6 / — |
| simons_297m | 38.4 / 90.8 | 44.2 / 88.2 | 49.0 / 88.4 | 52.2 / 88.2 |
| *points* | 5995 | 17985 | 23980 | 29975 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 46.3 / — | 66.1 / — | 88.8 / — |
| simons_297m | 42.9 / 84.7 | 61.1 / 90.5 | 83.9 / 90.3 |
| *points* | 25974 | 25948 | 26013 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 54.1 / — | 69.2 / — | 67.1 / — | 42.1 / — |
| simons_297m | 49.4 / 88.4 | 60.1 / 89.5 | 63.1 / 91.7 | 40.6 / 85.2 |
| *points* | 14066 | 20735 | 18785 | 24349 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 51.3 / — | 60.4 / — | 85.3 / — |
| simons_297m | 47.5 / 88.5 | 57.8 / 88.6 | 81.7 / 82.4 |
| *points* | 67353 | 10400 | 182 |

## Notes

- `ma13`: mean of the last 13 weeks (3.6s)
- `simons_297m`: abel-lab/Simons-297M@335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a, CPU batch size 64, independent SKU histories, context 104w (582.6s)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `simons_297m` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
