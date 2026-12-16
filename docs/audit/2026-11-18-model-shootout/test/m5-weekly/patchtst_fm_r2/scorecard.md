# m5-weekly — short protocol, test split

Horizon 13 weeks. Origins: 2015-12-28, 2016-01-25, 2016-02-22.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models ma13,patchtst_fm_r2 --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\test\m5-weekly\patchtst_fm_r2 --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77935 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.1 | 0.852 | -10.9 | 2.37 | — | — | — | 1999 | 77935 |
| patchtst_fm_r2 | 49.4 | 0.815 | -16.4 | 2.24 | 76.1 | 140.8 | — | 1999 | 77935 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 52.2 | 0.852 | -10.8 | 2.37 | — | — | — | 2000 | 77987 |
| patchtst_fm_r2 | 49.4 | 0.815 | -16.4 | 2.24 | 76.1 | 140.8 | — | 1999 | 77935 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 46.8 / — | 49.4 / — | 52.4 / — | 54.6 / — |
| patchtst_fm_r2 | 38.7 / 79.8 | 45.3 / 77.1 | 49.9 / 75.8 | 53.3 / 75.1 |
| *points* | 5995 | 17985 | 23980 | 29975 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 46.3 / — | 66.1 / — | 88.8 / — |
| patchtst_fm_r2 | 43.9 / 77.7 | 62.2 / 77.1 | 84.7 / 73.6 |
| *points* | 25974 | 25948 | 26013 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 54.1 / — | 69.2 / — | 67.1 / — | 42.1 / — |
| patchtst_fm_r2 | 50.3 / 78.1 | 58.6 / 75.0 | 66.8 / 75.7 | 41.5 / 76.2 |
| *points* | 14066 | 20735 | 18785 | 24349 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 51.3 / — | 60.4 / — | 85.3 / — |
| patchtst_fm_r2 | 48.4 / 76.6 | 59.2 / 73.3 | 79.5 / 63.7 |
| *points* | 67353 | 10400 | 182 |

## Notes

- `ma13`: mean of the last 13 weeks (4.3s)
- `patchtst_fm_r2`: ibm-granite/granite-timeseries-patchtst-fm-r2@b125275f9204d37cbb81fe47b9cf5e08a521e829, CPU batch size 64, independent SKU histories, context 104w (1520.6s)
- `ma13` left out {'insufficient_history': 1} (series × origins)
- `patchtst_fm_r2` left out {'insufficient_history': 5} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
