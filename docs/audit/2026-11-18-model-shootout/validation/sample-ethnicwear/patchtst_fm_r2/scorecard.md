# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --models ma13,patchtst_fm_r2 --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\sample-ethnicwear\patchtst_fm_r2 --save-rows --horizon 4 --step 2 --min-train 8 --n-test 2`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| patchtst_fm_r2 | 14.2 | 0.869 | -0.7 | 0.56 | 86.6 | 46.1 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 14.6 | 1.334 | 0.7 | 0.58 | — | — | — | 480 | 3840 |
| patchtst_fm_r2 | 14.2 | 0.869 | -0.7 | 0.56 | 86.6 | 46.1 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| ma13 | 14.4 / — | 14.6 / — |
| patchtst_fm_r2 | 14.0 / 85.2 | 14.2 / 87.1 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 13.5 / — | 13.4 / — | 34.2 / — |
| patchtst_fm_r2 | 14.3 / 82.7 | 14.0 / 80.7 | 13.8 / 96.5 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| ma13 | — / — | 13.4 / — |
| patchtst_fm_r2 | — / 100.0 | 14.0 / 84.7 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| ma13 | 14.6 / — |
| patchtst_fm_r2 | 14.2 / 86.6 |
| *points* | 3840 |

## Notes

- `ma13`: mean of the last 13 weeks (0.5s)
- `patchtst_fm_r2`: ibm-granite/granite-timeseries-patchtst-fm-r2@b125275f9204d37cbb81fe47b9cf5e08a521e829, CPU batch size 64, independent SKU histories, context 104w (171.0s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
