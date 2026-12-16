# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models ma13,chronos2_cross --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\m5-weekly\chronos2_cross --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77935 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.1 | 0.852 | -10.9 | 2.37 | — | — | — | 1999 | 77935 |
| chronos2_cross | 49.2 | 0.814 | -14.9 | 2.23 | 73.4 | 145.1 | — | 1999 | 77935 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | — | 2000 | 77987 |
| chronos2_cross | 49.2 | 0.814 | -14.9 | 2.23 | 73.4 | 145.1 | — | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 46.8 / — | 49.4 / — | 52.4 / — | 54.6 / — |
| chronos2_cross | 38.9 / 74.4 | 45.0 / 73.6 | 49.9 / 73.3 | 53.0 / 73.2 |
| *points* | 5995 | 17985 | 23980 | 29975 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 46.3 / — | 66.1 / — | 88.8 / — |
| chronos2_cross | 43.6 / 78.6 | 61.7 / 76.0 | 86.4 / 65.6 |
| *points* | 25974 | 25948 | 26013 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 54.1 / — | 69.2 / — | 67.1 / — | 42.1 / — |
| chronos2_cross | 50.3 / 78.5 | 62.0 / 68.1 | 64.5 / 69.9 | 40.7 / 77.7 |
| *points* | 14066 | 20735 | 18785 | 24349 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 51.3 / — | 60.4 / — | 85.3 / — |
| chronos2_cross | 48.3 / 73.3 | 58.2 / 73.8 | 77.9 / 76.4 |
| *points* | 67353 | 10400 | 182 |

## Notes

- `ma13`: mean of the last 13 weeks (3.5s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (135.1s)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `chronos2_cross` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
