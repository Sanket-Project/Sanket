# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `7baa405af0` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --max-validation-origins 2 --models seasonal_naive,zoo:ets,zoo:seasonal_naive,zoo:lightgbm,zoo:nhits,zoo:tft,zoo:timesfm,zoo:moirai,zoo:lag_llama --out ../../docs/audit/2026-11-18-model-upgrade/phase2/swecha-zoo`

## Same SKU-weeks for every model (936 points)

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | — | — | 0.0 | 36 | 936 |
| zoo:ets | 23.4 | 1.173 | -9.7 | 4.66 | 76.2 | 64.9 | 1.8 | 36 | 936 |
| zoo:seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | 80.3 | 79.5 | 0.0 | 36 | 936 |
| zoo:lightgbm | 25.9 | 1.256 | -10.6 | 5.17 | 62.0 | 50.0 | -0.7 | 36 | 936 |
| zoo:nhits | failed: ValueError: NHITS requires at least 104 training timestamp(s) (input_size=104, start_padding_enabled=False), but the shortest series has only 54 timestamp(s) available for training after removing val_size. | | | | | | | | |
| zoo:tft | failed: ValueError: TFT requires at least 104 training timestamp(s) (input_size=104, start_padding_enabled=False), but the shortest series has only 54 timestamp(s) available for training after removing val_size. | | | | | | | | |
| zoo:timesfm | failed: RuntimeError: TimesFM requires `pip install timesfm`. See google-research/timesfm. | | | | | | | | |
| zoo:moirai | failed: RuntimeError: Moirai requires `pip install uni2ts`. See SalesforceAIResearch/uni2ts. | | | | | | | | |
| zoo:lag_llama | failed: RuntimeError: Lag-Llama requires `pip install lag-llama` and huggingface_hub. | | | | | | | | |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P50 | 80% band holds % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | — | — | 0.0 | 36 | 936 |
| zoo:ets | 23.4 | 1.173 | -9.7 | 4.66 | 76.2 | 64.9 | 1.8 | 36 | 936 |
| zoo:seasonal_naive | 25.2 | 1.281 | -4.7 | 5.03 | 80.3 | 79.5 | 0.0 | 36 | 936 |
| zoo:lightgbm | 25.9 | 1.256 | -10.6 | 5.17 | 62.0 | 50.0 | -0.7 | 36 | 936 |
| zoo:nhits | failed: ValueError: NHITS requires at least 104 training timestamp(s) (input_size=104, start_padding_enabled=False), but the shortest series has only 54 timestamp(s) available for training after removing val_size. | | | | | | | | |
| zoo:tft | failed: ValueError: TFT requires at least 104 training timestamp(s) (input_size=104, start_padding_enabled=False), but the shortest series has only 54 timestamp(s) available for training after removing val_size. | | | | | | | | |
| zoo:timesfm | failed: RuntimeError: TimesFM requires `pip install timesfm`. See google-research/timesfm. | | | | | | | | |
| zoo:moirai | failed: RuntimeError: Moirai requires `pip install uni2ts`. See SalesforceAIResearch/uni2ts. | | | | | | | | |
| zoo:lag_llama | failed: RuntimeError: Lag-Llama requires `pip install lag-llama` and huggingface_hub. | | | | | | | | |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| seasonal_naive | 23.6 / — | 26.3 / — | 24.7 / — | 25.3 / — |
| zoo:ets | 15.4 / 86.1 | 20.6 / 75.0 | 24.6 / 72.6 | 25.4 / 77.8 |
| zoo:seasonal_naive | 23.6 / 86.1 | 26.3 / 81.5 | 24.7 / 79.9 | 25.3 / 78.9 |
| zoo:lightgbm | 17.3 / 70.8 | 22.6 / 65.3 | 27.0 / 60.8 | 28.4 / 59.2 |
| *points* | 72 | 216 | 288 | 360 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| seasonal_naive | 22.1 / — | 26.6 / — | 34.5 / — |
| zoo:ets | 21.9 / 72.4 | 23.0 / 75.3 | 29.4 / 80.8 |
| zoo:seasonal_naive | 22.1 / 76.9 | 26.6 / 81.7 | 34.5 / 82.4 |
| zoo:lightgbm | 26.0 / 55.4 | 21.4 / 63.5 | 34.2 / 67.0 |
| *points* | 312 | 312 | 312 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| seasonal_naive | 25.2 / — |
| zoo:ets | 23.4 / 76.2 |
| zoo:seasonal_naive | 25.2 / 80.3 |
| zoo:lightgbm | 25.9 / 62.0 |
| *points* | 936 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| seasonal_naive | 25.2 / — |
| zoo:ets | 23.4 / 76.2 |
| zoo:seasonal_naive | 25.2 / 80.3 |
| zoo:lightgbm | 25.9 / 62.0 |
| *points* | 936 |

## Notes

- `seasonal_naive`: same week last year (0.2s)
- `zoo:ets`: registered wrapper, default parameters (167.7s)
- `zoo:seasonal_naive`: registered wrapper, default parameters (101.1s)
- `zoo:lightgbm`: registered wrapper, default parameters (18.6s)
- MASE scale is the in-sample lag-52 naive error when a series has 104+ training weeks, else lag-1.
- Point-only baselines have no band, so band columns are empty.
