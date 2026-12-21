# SANKET forecasting model evaluation

**Keep Chronos‑2 as SANKET’s primary forecasting model.** It led on 13-week Walmart M5 accuracy, and its cross-learning configuration led on Swecha Demo at both horizons. Timestral‑28M is the strongest candidate for lower-cost CPU inference.

## Method

I tested five pinned checkpoints locally using their native quantile predictors. I interpreted “IBM Granite patch” as PatchTST‑FM r2 and “Able AI Siemens” as Abel AI’s Simons. Timestral‑28M and 209M filled two slots to measure the effect of model size. [Amazon](https://huggingface.co/amazon/chronos-2) · [Mistral](https://mistral.ai/news/timestral/) · [IBM](https://huggingface.co/ibm-granite/granite-timeseries-patchtst-fm-r2) · [Abel AI](https://abel.ai/research/introducing-simons/)

Every model used the same past sales at 4-, 13-, and 26-week horizons, with no fine-tuning or covariates. Three hash-verified sales snapshots supplied the rolling holdouts. Seeded synthetic tests covered short histories, missing weeks, intermittent demand and level shifts. All five completed 189 scoring batches and 18,092 matched forecast points each. The Swecha snapshot’s provenance and potential public-data pretraining overlap remain unverified.

## Results

WAPE divides the sum of absolute P50 forecast errors by total observed units sold. Lower is better. CPU p95 is for a warm batch of eight 13-week forecasts on four threads.

| Model | M5 13w | Swecha 13w | Ethnicwear 4w | Stress 13w | M5 / Swecha 26w | CPU p95 |
|---|---:|---:|---:|---:|---:|---:|
| Chronos‑2 | **46.57%** | 20.66% | 13.82% | 29.06% | 50.18% / **20.82%** | 323 ms |
| Mistral Timestral‑28M | 47.81% | 20.66% | 13.42% | 29.42% | **49.71%** / 21.24% | **102 ms** |
| Mistral Timestral‑209M | 47.51% | 21.22% | 13.26% | 27.48% | 50.29% / 21.43% | 633 ms |
| IBM Granite PatchTST‑FM r2 | 49.04% | **19.98%** | 13.14% | 30.11% | 50.70% / 20.86% | 3,441 ms |
| Abel AI Simons‑297M | 47.24% | 21.63% | **12.84%** | **25.33%** | 50.73% / 21.41% | 1,410 ms |

Chronos‑2 cross-learning reached **19.40% / 20.04%** WAPE on Swecha at 13/26 weeks. The four-week moving average scored 24.22% / 26.17%. Timestral‑28M’s 0.47-point lead on 26-week M5 had a paired 95% interval of −0.64 to +2.30 points. On 13-week M5, Chronos‑2’s nominal 80% band covered 75.5% of actuals, versus 81.5% for Timestral‑28M.

## Restructuring

Use one version-pinned Chronos‑2 predictor for baseline and hybrid workflows. Calibrate P10–P90 by lead time and demand segment. Enable cross-learning for related SKU groups that improve on fresh, tenant-scoped holdouts. Run Timestral‑28M in shadow mode and use forecast error, interval coverage, CPU usage and replenishment outcomes to decide whether to promote it.

Frontend typecheck passed. Lint reported five warnings and zero errors. Frontend tests passed 896/896, and ML harness checks passed 48/48. The backend suite had 1,606 passes and one Hypothesis input-generation health-check failure. All nine allocation tests and the exact-seed rerun passed.
