# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `01706593f8` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --horizon 4 --step 2 --min-train 8 --n-test 2 --models chronos2_cross,t0_gamma,tirex2_fevbench --out ../../docs/audit/2026-11-18-model-upgrade/phase1/ethnicwear-comparison`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2_cross | 14.2 | 0.896 | -1.2 | 0.57 | 92.4 | 59.7 | — | 480 | 3840 |
| t0_gamma | 14.7 | 0.936 | -1.5 | 0.58 | 91.5 | 59.3 | — | 480 | 3840 |
| tirex2_fevbench | 14.1 | 0.843 | -0.8 | 0.56 | 81.6 | 42.5 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2_cross | 14.2 | 0.896 | -1.2 | 0.57 | 92.4 | 59.7 | — | 480 | 3840 |
| t0_gamma | 14.7 | 0.936 | -1.5 | 0.58 | 91.5 | 59.3 | — | 480 | 3840 |
| tirex2_fevbench | 14.1 | 0.843 | -0.8 | 0.56 | 81.6 | 42.5 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| chronos2_cross | 14.2 / 88.0 | 14.3 / 93.8 |
| t0_gamma | 14.6 / 86.4 | 14.7 / 93.2 |
| tirex2_fevbench | 14.1 / 78.5 | 14.1 / 82.6 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| chronos2_cross | 14.3 / 91.0 | 14.5 / 89.5 | 12.2 / 96.6 |
| t0_gamma | 14.7 / 87.8 | 15.0 / 89.5 | 12.8 / 97.2 |
| tirex2_fevbench | 14.1 / 77.9 | 14.0 / 75.5 | 13.8 / 91.4 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| chronos2_cross | — / 100.0 | 14.2 / 91.3 |
| t0_gamma | — / 98.8 | 14.6 / 90.4 |
| tirex2_fevbench | — / 99.6 | 14.0 / 79.0 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| chronos2_cross | 14.2 / 92.4 |
| t0_gamma | 14.7 / 91.5 |
| tirex2_fevbench | 14.1 / 81.6 |
| *points* | 3840 |

## Notes

- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (9.3s)
- `t0_gamma`: theforecastingcompany/t0-gamma@fef67abad3eed4f227c7b536a6e8ee4e9ab1080d, CPU batch size 64, independent SKU histories, context 104w (13.9s)
- `tirex2_fevbench`: NX-AI/TiRex-2-fevbench@acd6153b8ee2179f38cfd3cc4fd64a3c045a424f, CPU batch size 64, independent SKU histories, context 104w (85.7s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
