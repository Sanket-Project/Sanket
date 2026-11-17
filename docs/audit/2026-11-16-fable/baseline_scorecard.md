# Baseline scorecard — before any accuracy change

Audit of 2026-11-16, branch `audit/2026-11-16-fable`. Every number below comes
from the frozen harness in `backend/ml/benchmarks/harness/`, on snapshots pinned
by SHA-256 in `datasets.lock.json`, and every run's own `scorecard.md` (linked)
carries its git SHA, library versions and exact command. "Production model"
means what customers are served today: **Chronos zero-shot, `amazon/chronos-t5-small`,
20 samples, 104-week context**, through the same censoring and post-processing code.

## How to read it

- **WAPE**: total absolute error ÷ total units sold. 20% means that for every
  100 units sold, the forecast was off by 20 in total.
- **Accuracy (100 − WAPE)**: the same number turned around, for the "out of 100" view.
- **80% band holds**: share of actual weeks inside the P10–P90 range. It should be about 80.
- **FVA**: WAPE points gained over the same-week-last-year forecast (seasonal naive).
- All models are scored on the **same SKU-weeks** (the intersection), so rows compare fairly.

## Datasets

| Snapshot | What it is | Series × weeks | Real? |
|---|---|---|---|
| `swecha-demo` | Local fashion workspace, read through the production loader | 36 × 105 | Unconfirmed; looks generated (9 SKUs in each of 4 categories, no zero weeks, no stockouts) |
| `sample-ethnicwear` | Local fashion workspace | 480 × 20 | Looks generated (weekly totals within ±2%) |
| `m5-weekly` | Walmart M5, 2,000 SKU-store series, seeded sample, aggregated to Monday weeks | 2,000 × 277 | **Real**, US retail |

## Production model vs simple baselines

13-week horizon unless noted. Validation = the origins used for tuning; test =
the newest origins, touched only for this baseline and the final report
(`test_runs.log`).

| Dataset · split · origins | Production model WAPE | Accuracy | Best simple baseline | Seasonal naive | 80% band holds | Bias | Run |
|---|---|---|---|---|---|---|---|
| swecha-demo · validation · 5 | **23.3** | 76.7 | 25.4 (seasonal naive) | 25.4 | 64.3 | −3.0 | [scorecard](swecha-demo-validation/scorecard.md) |
| swecha-demo · test · 3 | **19.9** | 80.1 | 22.1 (4-week mean) | 25.4 | 66.5 | −6.9 | [scorecard](swecha-demo-test/scorecard.md) |
| swecha-demo · 26-week · 2 | 22.0 | 78.0 | 22.2 (13-week mean) | 25.4 | 66.1 | −3.4 | [scorecard](swecha-demo-long26/scorecard.md) |
| swecha-demo · 52-week · 1 | 23.8 | 76.2 | 25.0 (13-week mean) | 25.4 | 63.2 | −1.8 | [scorecard](swecha-demo-long52/scorecard.md) |
| sample-ethnicwear · validation · 2 (4-week) | 15.0 | 85.0 | **14.3** (4-week mean) | n/a (20 weeks) | 64.4 | −3.1 | [scorecard](sample-ethnicwear-validation/scorecard.md) |
| sample-ethnicwear · test · 2 (4-week) | 13.7 | 86.3 | **13.5** (4-week mean) | n/a | 67.7 | −1.4 | [scorecard](sample-ethnicwear-test/scorecard.md) |
| m5-weekly · validation · 3 | **56.6** | 43.4 | 58.9 (13-week mean) | 72.1 | 74.3 | **−18.7** | [scorecard](m5-weekly-validation/scorecard.md) |
| m5-weekly · test · 3 | 52.6 | 47.4 | **52.0** (13-week mean) | 69.7 | 73.1 | **−21.7** | [scorecard](m5-weekly-test/scorecard.md) |

What the baseline says:

1. **The production model beats seasonal naive everywhere it can be measured**,
   by 2 to 17 WAPE points, but only by 0 to 2 points over a plain moving average.
   On sample-ethnicwear a 4-week mean is slightly better, and on M5's test
   weeks a 13-week mean is too (52.0 against 52.6).
2. **Its "80%" band is too narrow**: it holds 63–68% of actuals on the local
   data and 74% on M5. A buyer planning safety stock from P90 would stock out
   more often than the label implies.
3. **On real retail data (M5) it under-forecasts by 19–22%**, and SKU-week error is
   high (WAPE 57%) because most M5 series sell a few units a week, many of them
   intermittently. Error falls to 46% on smooth series and 39.5% one week ahead.
4. Error grows with horizon: swecha-demo validation 16.8% at 1 week ahead,
   25.3% at 9–13 weeks; M5 39.5% → 64.2%.

## Model zoo on swecha-demo

Two validation origins, 13 weeks, 936 shared SKU-weeks. None of these models
serves customers (see `phase2_bugs.md` B8).

| Model | Status | WAPE | 80% band holds | Run |
|---|---|---|---|---|
| Chronos t5-small (production path) | runs | 22.2 | 63.5 | [reference](swecha-demo-zoo/reference/scorecard.md) |
| ETS | runs | 23.4 | 76.2 | [ets](swecha-demo-zoo/ets/scorecard.md) |
| Seasonal naive (zoo wrapper) | runs | 25.2 | 80.3 | [seasonal_naive](swecha-demo-zoo/seasonal_naive/scorecard.md) |
| LightGBM | runs | 25.9 | 62.0 | [lightgbm](swecha-demo-zoo/lightgbm/scorecard.md) |
| N-HiTS, TFT | cannot run: need 104 training weeks, SKUs have 54–67 | — | — | [nhits](swecha-demo-zoo/nhits/scorecard.md), [tft](swecha-demo-zoo/tft/scorecard.md) |
| TimesFM, Lag-Llama, Moirai | cannot run: package not installed | — | — | [timesfm](swecha-demo-zoo/timesfm/scorecard.md) |
| DeepAR | did not finish in 40 min | — | — | driver log |
| Croston | hung after a worker `MemoryError` (B5) | — | — | driver log |
| Zoo Chronos wrapper | crashed, 9.15 GB peak (B6) | — | — | driver log |
| ADIDA | not registered | — | — | — |
| StackedEnsemble, hybrid | not measurable: the ensemble needs trained members that serve, and the hybrid has no point-in-time signal history to replay (146 Google Trends rows from one day) | — | — | — |

## Commands

From `backend/ml`, with `HF_HUB_OFFLINE=1`, and since the serving default is now
Chronos-2, with `ML_CHRONOS_REPO=amazon/chronos-t5-small ML_ZERO_SHOT_CROSS_LEARNING=false`
to reproduce the `chronos` column (each scorecard records the repo it ran):

```bash
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-validation
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split test --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-test
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --protocol long --horizon 26 --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-long26
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --protocol long --horizon 52 --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/swecha-demo-long52
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos --out ../../docs/audit/2026-11-16-fable/sample-ethnicwear-validation
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split test --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos --out ../../docs/audit/2026-11-16-fable/sample-ethnicwear-test
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --max-validation-origins 3 --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/m5-weekly-validation
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/m5-weekly-test
# zoo: one run per model, two validation origins
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --max-validation-origins 2 --models seasonal_naive,zoo:<name> --out ../../docs/audit/2026-11-16-fable/swecha-demo-zoo/<name>
```

Snapshots are rebuilt with `benchmarks.harness.export_snapshot` (tenant
workspaces) and `benchmarks.harness.m5` (M5); a snapshot whose bytes differ
from the lock is refused.
