# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-03, 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --models ma13,timestral_28m --out C:\Users\admin\Desktop\Prisma\.claude\worktrees\model-shootout\docs\audit\2026-11-18-model-shootout\validation\m5-weekly\timestral_28m --save-rows --max-validation-origins 3`

## Same SKU-weeks for every model (77714 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 59.0 | 1.014 | 3.5 | 2.44 | — | — | — | 1995 | 77714 |
| timestral_28m | 52.8 | 0.948 | -8.6 | 2.18 | 82.2 | 174.0 | — | 1995 | 77714 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ma13 | 59.0 | 1.015 | 3.5 | 2.44 | — | — | — | 1995 | 77805 |
| timestral_28m | 52.8 | 0.948 | -8.6 | 2.18 | 82.2 | 174.0 | — | 1995 | 77714 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| ma13 | 45.6 / — | 51.7 / — | 57.8 / — | 67.8 / — |
| timestral_28m | 37.2 / 82.0 | 45.4 / 82.2 | 52.8 / 82.2 | 61.1 / 82.3 |
| *points* | 5978 | 17934 | 23912 | 29890 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| ma13 | 54.0 / — | 69.8 / — | 91.9 / — |
| timestral_28m | 47.8 / 82.0 | 63.5 / 80.5 | 86.8 / 84.1 |
| *points* | 25935 | 25883 | 25896 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| ma13 | 69.8 / — | 72.9 / — | 73.1 / — | 45.4 / — |
| timestral_28m | 58.7 / 82.4 | 64.9 / 82.8 | 65.1 / 83.0 | 43.1 / 81.0 |
| *points* | 14118 | 21008 | 18707 | 23881 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| ma13 | 58.7 / — | 60.8 / — | 65.8 / — |
| timestral_28m | 52.2 / 82.2 | 56.3 / 82.7 | 65.9 / 76.2 |
| *points* | 64155 | 12610 | 949 |

## Notes

- `ma13`: mean of the last 13 weeks (6.1s)
- `timestral_28m`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, CPU batch size 64, independent SKU histories, context 104w (59.4s)
- `ma13` left out {'insufficient_history': 8} (series × origins)
- `timestral_28m` left out {'insufficient_history': 15} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
