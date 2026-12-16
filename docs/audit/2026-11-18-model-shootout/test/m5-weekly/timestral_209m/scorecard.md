# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models ma13,timestral_209m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\m5-weekly\timestral_209m --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77935 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.1 | 0.852 | -10.9 | 2.37 | — | — | — | 1999 | 77935 |
| timestral_209m | 49.0 | 0.811 | -15.9 | 2.23 | 82.0 | 152.3 | — | 1999 | 77935 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | — | 2000 | 77987 |
| timestral_209m | 49.0 | 0.811 | -15.9 | 2.23 | 82.0 | 152.3 | — | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 46.8 / — | 49.4 / — | 52.4 / — | 54.6 / — |
| timestral_209m | 38.5 / 83.1 | 44.3 / 81.4 | 49.5 / 82.3 | 53.3 / 82.0 |
| *points* | 5995 | 17985 | 23980 | 29975 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 46.3 / — | 66.1 / — | 88.8 / — |
| timestral_209m | 43.4 / 81.7 | 62.2 / 81.4 | 84.9 / 83.0 |
| *points* | 25974 | 25948 | 26013 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 54.1 / — | 69.2 / — | 67.1 / — | 42.1 / — |
| timestral_209m | 49.6 / 82.9 | 60.7 / 82.1 | 65.1 / 84.2 | 41.0 / 79.9 |
| *points* | 14066 | 20735 | 18785 | 24349 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 51.3 / — | 60.4 / — | 85.3 / — |
| timestral_209m | 48.1 / 82.1 | 58.5 / 81.8 | 80.5 / 74.2 |
| *points* | 67353 | 10400 | 182 |

## Notes

- `ma13`: mean of the last 13 weeks (3.4s)
- `timestral_209m`: mistralai/Timestral-209M@9874d252ab0aae16f7f7c999f98f98d6ad7d8365, CPU batch size 64, independent SKU histories, context 104w (293.8s)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `timestral_209m` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
