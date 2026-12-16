# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-03, 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --models ma13,patchtst_fm_r2 --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\m5-weekly\patchtst_fm_r2 --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77714 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 59.0 | 1.014 | 3.5 | 2.44 | — | — | — | 1995 | 77714 |
| patchtst_fm_r2 | 52.4 | 0.957 | -11.5 | 2.17 | 76.6 | 152.2 | — | 1995 | 77714 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 59.0 | 1.015 | 3.5 | 2.44 | — | — | — | 1995 | 77805 |
| patchtst_fm_r2 | 52.4 | 0.957 | -11.5 | 2.17 | 76.6 | 152.2 | — | 1995 | 77714 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 45.6 / — | 51.7 / — | 57.8 / — | 67.8 / — |
| patchtst_fm_r2 | 37.9 / 79.0 | 46.2 / 79.0 | 52.7 / 76.3 | 59.4 / 75.0 |
| *points* | 5978 | 17934 | 23912 | 29890 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 54.0 / — | 69.8 / — | 91.9 / — |
| patchtst_fm_r2 | 46.9 / 77.4 | 65.0 / 76.7 | 87.7 / 75.7 |
| *points* | 25935 | 25883 | 25896 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 69.8 / — | 72.9 / — | 73.1 / — | 45.4 / — |
| patchtst_fm_r2 | 58.4 / 76.7 | 64.7 / 75.9 | 67.1 / 76.8 | 42.0 / 77.0 |
| *points* | 14118 | 21008 | 18707 | 23881 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 58.7 / — | 60.8 / — | 65.8 / — |
| patchtst_fm_r2 | 51.5 / 77.5 | 56.8 / 73.0 | 85.3 / 67.5 |
| *points* | 64155 | 12610 | 949 |

## Notes

- `ma13`: mean of the last 13 weeks (8.3s)
- `patchtst_fm_r2`: ibm-granite/granite-timeseries-patchtst-fm-r2@b125275f9204d37cbb81fe47b9cf5e08a521e829, CPU batch size 64, independent SKU histories, context 104w (2077.4s)
- `ma13` left out {'insufficient_history': 8} (series × origins)
- `patchtst_fm_r2` left out {'insufficient_history': 15} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
