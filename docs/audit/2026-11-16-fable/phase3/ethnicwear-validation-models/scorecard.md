# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos,chronos_bolt_small,chronos2,chronos2_cross,cal:chronos2 --out ../../docs/audit/2026-11-16-fable/phase3/ethnicwear-validation-models`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 16.5 | 0.985 | -0.8 | 0.66 | — | — | — | 480 | 3840 |
| ma4 | 14.3 | 1.046 | -0.3 | 0.57 | — | — | — | 480 | 3840 |
| chronos | 15.0 | 0.872 | -3.1 | 0.60 | 64.4 | 39.1 | — | 480 | 3840 |
| chronos_bolt_small | 14.4 | 0.902 | -1.9 | 0.57 | 93.6 | 69.4 | — | 480 | 3840 |
| chronos2 | 14.6 | 0.908 | -2.1 | 0.58 | 91.9 | 61.8 | — | 480 | 3840 |
| chronos2_cross | 14.2 | 0.896 | -1.2 | 0.57 | 92.4 | 59.7 | — | 480 | 3840 |
| cal:chronos2 | 14.6 | 0.908 | -2.1 | 0.58 | 91.9 | 61.8 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 16.5 | 0.985 | -0.8 | 0.66 | — | — | — | 480 | 3840 |
| ma4 | 14.3 | 1.046 | -0.3 | 0.57 | — | — | — | 480 | 3840 |
| chronos | 15.0 | 0.872 | -3.1 | 0.60 | 64.4 | 39.1 | — | 480 | 3840 |
| chronos_bolt_small | 14.4 | 0.902 | -1.9 | 0.57 | 93.6 | 69.4 | — | 480 | 3840 |
| chronos2 | 14.6 | 0.908 | -2.1 | 0.58 | 91.9 | 61.8 | — | 480 | 3840 |
| chronos2_cross | 14.2 | 0.896 | -1.2 | 0.57 | 92.4 | 59.7 | — | 480 | 3840 |
| cal:chronos2 | 14.6 | 0.908 | -2.1 | 0.58 | 91.9 | 61.8 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| last_value | 15.8 / — | 16.7 / — |
| ma4 | 14.1 / — | 14.4 / — |
| chronos | 14.9 / 60.3 | 15.0 / 65.8 |
| chronos_bolt_small | 14.5 / 89.6 | 14.4 / 95.0 |
| chronos2 | 14.7 / 86.6 | 14.6 / 93.7 |
| chronos2_cross | 14.2 / 88.0 | 14.3 / 93.8 |
| cal:chronos2 | 14.7 / 86.6 | 14.6 / 93.7 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 16.8 / — | 16.7 / — | 10.6 / — |
| ma4 | 14.0 / — | 14.2 / — | 19.8 / — |
| chronos | 15.4 / 68.1 | 14.5 / 67.5 | 11.8 / 57.6 |
| chronos_bolt_small | 14.6 / 92.4 | 14.6 / 91.3 | 11.8 / 97.1 |
| chronos2 | 14.7 / 90.4 | 14.9 / 89.7 | 11.8 / 95.7 |
| chronos2_cross | 14.3 / 91.0 | 14.5 / 89.5 | 12.2 / 96.6 |
| cal:chronos2 | 14.7 / 90.4 | 14.9 / 89.7 | 11.8 / 95.7 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| last_value | — / — | 16.5 / — |
| ma4 | — / — | 13.9 / — |
| chronos | — / 100.0 | 14.9 / 59.3 |
| chronos_bolt_small | — / 100.0 | 14.4 / 92.7 |
| chronos2 | — / 100.0 | 14.6 / 90.8 |
| chronos2_cross | — / 100.0 | 14.2 / 91.3 |
| cal:chronos2 | — / 100.0 | 14.6 / 90.8 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| last_value | 16.5 / — |
| ma4 | 14.3 / — |
| chronos | 15.0 / 64.4 |
| chronos_bolt_small | 14.4 / 93.6 |
| chronos2 | 14.6 / 91.9 |
| chronos2_cross | 14.2 / 92.4 |
| cal:chronos2 | 14.6 / 91.9 |
| *points* | 3840 |

## Notes

- `last_value`: last complete week, repeated (2.1s)
- `ma4`: mean of the last 4 weeks (2.3s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (185.0s)
- `chronos_bolt_small`: amazon/chronos-bolt-small@772f3d25, context 104w (11.8s)
- `chronos2`: amazon/chronos-2@29ec3766, context 104w (30.2s)
- `chronos2_cross`: amazon/chronos-2@29ec3766, cross-learning across the tenant, context 104w (21.9s)
- `cal:chronos2`: amazon/chronos-2@29ec3766, context 104w; band calibrated on 3 in-sample backtests (30.2s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
