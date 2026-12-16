# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-03, 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --models ma13,chronos2_cross --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\m5-weekly\chronos2_cross --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77714 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 59.0 | 1.014 | 3.5 | 2.44 | — | — | — | 1995 | 77714 |
| chronos2_cross | 53.5 | 0.975 | -9.2 | 2.21 | 74.2 | 164.0 | — | 1995 | 77714 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 59.0 | 1.015 | 3.5 | 2.44 | — | — | — | 1995 | 77805 |
| chronos2_cross | 53.5 | 0.975 | -9.2 | 2.21 | 74.2 | 164.0 | — | 1995 | 77714 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 45.6 / — | 51.7 / — | 57.8 / — | 67.8 / — |
| chronos2_cross | 38.5 / 74.9 | 46.9 / 76.2 | 53.5 / 74.1 | 61.1 / 73.0 |
| *points* | 5978 | 17934 | 23912 | 29890 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 54.0 / — | 69.8 / — | 91.9 / — |
| chronos2_cross | 48.4 / 78.5 | 64.2 / 75.9 | 88.3 / 68.2 |
| *points* | 25935 | 25883 | 25896 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 69.8 / — | 72.9 / — | 73.1 / — | 45.4 / — |
| chronos2_cross | 58.8 / 77.8 | 65.3 / 70.4 | 66.8 / 70.0 | 44.0 / 78.7 |
| *points* | 14118 | 21008 | 18707 | 23881 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 58.7 / — | 60.8 / — | 65.8 / — |
| chronos2_cross | 52.8 / 73.6 | 57.3 / 76.9 | 66.3 / 77.1 |
| *points* | 64155 | 12610 | 949 |

## Notes

- `ma13`: mean of the last 13 weeks (4.0s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (132.0s)
- `ma13` left out {'insufficient_history': 8} (series × origins)
- `chronos2_cross` left out {'insufficient_history': 15} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
