# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `e7863986d9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos --out ../../docs/audit/2026-11-16-fable/sample-ethnicwear-validation`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 16.5 | 0.985 | -0.8 | 0.66 | — | — | — | 480 | 3840 |
| ma4 | 14.3 | 1.046 | -0.3 | 0.57 | — | — | — | 480 | 3840 |
| chronos | 15.0 | 0.872 | -3.1 | 0.60 | 64.4 | 39.1 | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| last_value | 16.5 | 0.985 | -0.8 | 0.66 | — | — | — | 480 | 3840 |
| ma4 | 14.3 | 1.046 | -0.3 | 0.57 | — | — | — | 480 | 3840 |
| chronos | 15.0 | 0.872 | -3.1 | 0.60 | 64.4 | 39.1 | — | 480 | 3840 |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| last_value | 15.8 / — | 16.7 / — |
| ma4 | 14.1 / — | 14.4 / — |
| chronos | 14.9 / 60.3 | 15.0 / 65.8 |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| last_value | 16.8 / — | 16.7 / — | 10.6 / — |
| ma4 | 14.0 / — | 14.2 / — | 19.8 / — |
| chronos | 15.4 / 68.1 | 14.5 / 67.5 | 11.8 / 57.6 |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| last_value | — / — | 16.5 / — |
| ma4 | — / — | 13.9 / — |
| chronos | — / 100.0 | 14.9 / 59.3 |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| last_value | 16.5 / — |
| ma4 | 14.3 / — |
| chronos | 15.0 / 64.4 |
| *points* | 3840 |

## Notes

- `last_value`: last complete week, repeated (2.9s)
- `ma4`: mean of the last 4 weeks (2.7s)
- `chronos`: amazon/chronos-t5-small, 20 samples, context 104w (249.3s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
