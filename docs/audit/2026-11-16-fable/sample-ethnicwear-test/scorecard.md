# sample-ethnicwear — short protocol, test split

Horizon 4 weeks. Origins: 2026-09-21, 2026-10-05.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split test --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos --out ../../docs/audit/2026-11-16-fable/sample-ethnicwear-test`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 16.4 | 0.978 | -0.1 | 0.65 | — | — | — | 480 | 3840 |
| ma4 | 13.5 | 0.829 | 0.5 | 0.53 | — | — | — | 480 | 3840 |
| chronos | 13.7 | 0.850 | -1.4 | 0.54 | 67.7 | 38.0 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 16.4 | 0.978 | -0.1 | 0.65 | — | — | — | 480 | 3840 |
| ma4 | 13.5 | 0.829 | 0.5 | 0.53 | — | — | — | 480 | 3840 |
| chronos | 13.7 | 0.850 | -1.4 | 0.54 | 67.7 | 38.0 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| last_value | 16.4 / — | 16.4 / — |
| ma4 | 13.8 / — | 13.4 / — |
| chronos | 14.1 / 65.6 | 13.6 / 68.3 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 16.6 / — | 16.7 / — | 13.0 / — |
| ma4 | 13.3 / — | 14.4 / — | 11.9 / — |
| chronos | 13.6 / 75.3 | 14.4 / 70.0 | 12.1 / 57.7 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| last_value | — / — | 16.4 / — |
| ma4 | — / — | 13.5 / — |
| chronos | — / 100.0 | 13.7 / 63.0 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| last_value | 16.4 / — |
| ma4 | 13.5 / — |
| chronos | 13.7 / 67.7 |
| *points* | 3840 |

## Notes

- `last_value`: last complete week, repeated (2.4s)
- `ma4`: mean of the last 4 weeks (2.1s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (229.7s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
