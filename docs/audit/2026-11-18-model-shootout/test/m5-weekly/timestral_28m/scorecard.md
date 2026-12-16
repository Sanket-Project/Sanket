# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models ma13,timestral_28m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\m5-weekly\timestral_28m --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77935 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.1 | 0.852 | -10.9 | 2.37 | — | — | — | 1999 | 77935 |
| timestral_28m | 48.9 | 0.812 | -15.8 | 2.22 | 82.1 | 153.3 | — | 1999 | 77935 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | — | 2000 | 77987 |
| timestral_28m | 48.9 | 0.812 | -15.8 | 2.22 | 82.1 | 153.3 | — | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 46.8 / — | 49.4 / — | 52.4 / — | 54.6 / — |
| timestral_28m | 38.6 / 83.5 | 44.6 / 81.1 | 49.3 / 82.1 | 53.0 / 82.4 |
| *points* | 5995 | 17985 | 23980 | 29975 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 46.3 / — | 66.1 / — | 88.8 / — |
| timestral_28m | 43.2 / 82.0 | 62.5 / 81.4 | 85.1 / 82.8 |
| *points* | 25974 | 25948 | 26013 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 54.1 / — | 69.2 / — | 67.1 / — | 42.1 / — |
| timestral_28m | 49.7 / 83.5 | 60.9 / 81.9 | 64.7 / 84.1 | 40.7 / 79.9 |
| *points* | 14066 | 20735 | 18785 | 24349 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 51.3 / — | 60.4 / — | 85.3 / — |
| timestral_28m | 48.0 / 82.1 | 58.0 / 82.3 | 80.8 / 72.5 |
| *points* | 67353 | 10400 | 182 |

## Notes

- `ma13`: mean of the last 13 weeks (3.7s)
- `timestral_28m`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, CPU batch size 64, independent SKU histories, context 104w (47.8s)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `timestral_28m` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
