# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-03, 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `01706593f8` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --max-validation-origins 3 --models chronos2_cross,t0_gamma,tirex2_fevbench --out ../../docs/audit/2026-11-18-model-upgrade/phase1/m5-comparison`

## Same SKU-weeks for every model (77714 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2_cross | 53.5 | 0.975 | -9.2 | 2.21 | 74.2 | 164.0 | — | 1995 | 77714 |
| t0_gamma | 53.3 | 0.964 | -13.8 | 2.20 | 79.9 | 168.6 | — | 1995 | 77714 |
| tirex2_fevbench | 52.9 | 0.955 | -13.1 | 2.19 | 80.6 | 155.0 | — | 1995 | 77714 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2_cross | 53.5 | 0.975 | -9.2 | 2.21 | 74.2 | 164.0 | — | 1995 | 77714 |
| t0_gamma | 53.3 | 0.964 | -13.8 | 2.20 | 79.9 | 168.6 | — | 1995 | 77714 |
| tirex2_fevbench | 52.9 | 0.955 | -13.1 | 2.19 | 80.6 | 155.0 | — | 1995 | 77714 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| chronos2_cross | 38.5 / 74.9 | 46.9 / 76.2 | 53.5 / 74.1 | 61.1 / 73.0 |
| t0_gamma | 38.1 / 81.1 | 46.8 / 80.9 | 53.5 / 80.0 | 60.7 / 78.9 |
| tirex2_fevbench | 37.8 / 78.7 | 46.0 / 80.4 | 53.1 / 80.6 | 60.7 / 81.1 |
| *points* | 5978 | 17934 | 23912 | 29890 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| chronos2_cross | 48.4 / 78.5 | 64.2 / 75.9 | 88.3 / 68.2 |
| t0_gamma | 47.6 / 80.5 | 66.7 / 79.4 | 88.4 / 79.8 |
| tirex2_fevbench | 47.3 / 80.1 | 65.7 / 79.2 | 88.5 / 82.6 |
| *points* | 25935 | 25883 | 25896 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| chronos2_cross | 58.8 / 77.8 | 65.3 / 70.4 | 66.8 / 70.0 | 44.0 / 78.7 |
| t0_gamma | 58.7 / 79.7 | 65.1 / 80.4 | 68.2 / 80.2 | 43.3 / 79.4 |
| tirex2_fevbench | 57.7 / 78.7 | 67.2 / 82.1 | 67.2 / 82.1 | 42.9 / 79.2 |
| *points* | 14118 | 21008 | 18707 | 23881 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| chronos2_cross | 52.8 / 73.6 | 57.3 / 76.9 | 66.3 / 77.1 |
| t0_gamma | 52.3 / 79.8 | 59.1 / 80.2 | 69.9 / 81.3 |
| tirex2_fevbench | 52.4 / 80.8 | 55.7 / 80.3 | 67.0 / 71.7 |
| *points* | 64155 | 12610 | 949 |

## Notes

- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (144.7s)
- `t0_gamma`: theforecastingcompany/t0-gamma@fef67abad3eed4f227c7b536a6e8ee4e9ab1080d, CPU batch size 64, independent SKU histories, context 104w (209.9s)
- `tirex2_fevbench`: NX-AI/TiRex-2-fevbench@acd6153b8ee2179f38cfd3cc4fd64a3c045a424f, CPU batch size 64, independent SKU histories, context 104w (518.5s)
- `chronos2_cross` left out {'insufficient_history': 15} (series × origins)
- `t0_gamma` left out {'insufficient_history': 15} (series × origins)
- `tirex2_fevbench` left out {'insufficient_history': 15} (series × origins)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
