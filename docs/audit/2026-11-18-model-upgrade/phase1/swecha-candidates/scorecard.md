# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `7baa405af0` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models chronos2_cross,t0_gamma,tirex2_fevbench --out ../../docs/audit/2026-11-18-model-upgrade/phase1/swecha-candidates`

## Same SKU-weeks for every model (2340 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2_cross | 20.4 | 0.970 | 0.8 | 3.79 | 82.3 | 65.2 | — | 36 | 2340 |
| t0_gamma | 22.7 | 1.069 | 0.6 | 4.23 | 80.9 | 74.3 | — | 36 | 2340 |
| tirex2_fevbench | failed: InductorError: RuntimeError: Compiler: cl is not found.

Set TORCHDYNAMO_VERBOSE=1 for the internal stack trace (please do this especially if you're reporting a bug to PyTorch). For even more developer context, set TORCH_LOGS="+dynamo"
 | | | | | | | | |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2_cross | 20.4 | 0.970 | 0.8 | 3.79 | 82.3 | 65.2 | — | 36 | 2340 |
| t0_gamma | 22.7 | 1.069 | 0.6 | 4.23 | 80.9 | 74.3 | — | 36 | 2340 |
| tirex2_fevbench | failed: InductorError: RuntimeError: Compiler: cl is not found.

Set TORCHDYNAMO_VERBOSE=1 for the internal stack trace (please do this especially if you're reporting a bug to PyTorch). For even more developer context, set TORCH_LOGS="+dynamo"
 | | | | | | | | |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| chronos2_cross | 15.6 / 86.1 | 19.3 / 82.6 | 21.0 / 81.9 | 21.4 / 81.6 |
| t0_gamma | 16.5 / 87.2 | 20.6 / 80.7 | 23.7 / 80.3 | 24.4 / 80.1 |
| *points* | 180 | 540 | 720 | 900 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| chronos2_cross | 19.0 / 76.3 | 18.6 / 85.0 | 28.4 / 85.5 |
| t0_gamma | 22.1 / 78.1 | 21.1 / 80.4 | 28.2 / 84.1 |
| *points* | 780 | 780 | 780 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| chronos2_cross | 20.4 / 82.3 |
| t0_gamma | 22.7 / 80.9 |
| *points* | 2340 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| chronos2_cross | 20.4 / 82.3 |
| t0_gamma | 22.7 / 80.9 |
| *points* | 2340 |

## Notes

- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (3.8s)
- `t0_gamma`: theforecastingcompany/t0-gamma@fef67abad3eed4f227c7b536a6e8ee4e9ab1080d, CPU batch size 64, independent SKU histories, context 104w (4.0s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
