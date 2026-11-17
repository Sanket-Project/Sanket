# Accuracy report — Phase 3

Audit of 2026-11-16, worked on 17 Nov 2026. Same frozen harness, same hashed
snapshots and same scoring as `baseline_scorecard.md`. The model was chosen on
the **validation** origins only; the **test** origins were then run once for the
chosen model. Every number has its command at the bottom.

## The answer in one paragraph

Customers now get **Chronos-2** instead of Chronos t5-small. On the newest weeks
we held back (test split, 13 weeks ahead), SKU-week error fell from **19.9% to
17.8%** on swecha-demo, from 13.7% to 13.0% on sample-ethnicwear (4 weeks
ahead), and is **49.1%** on real Walmart M5 data (old model: 52.6%, slightly worse than a plain 13-week average at 52.0%).
Read as "accuracy out of 100" (100 − WAPE): **about 82 on the fashion workspace
data, up from 80; about 51 on real, noisy SKU-level retail data, up from 47**. The bigger
change is the likely range: the "80%" band held 66–68% of actual weeks before
and **79–87%** now, so it finally means what it says. Two caveats: both local
workspaces look generated, so the only real-sales check is M5 (US retail); and
at 27–52 weeks ahead Chronos-2 was slightly worse on the single origin we have.

## What changed in the forecast customers get

The served model moves from **`amazon/chronos-t5-small`, 20 sampled paths** to
**`amazon/chronos-2` (pinned commit `29ec3766`), direct P10/P50/P90 output,
with cross-learning across one tenant's SKUs** (`zero_shot_cross_learning`).
Cross-learning lets a tenant's SKUs inform each other's forecast inside one
request; a request only ever carries one tenant, so no tenant's data reaches
another's forecast. Nothing else in the pipeline changed: the same loader, the
same censoring step, the same 104-week context, the same post-processing.

Why this model: newest Chronos release; already supported by the pinned library
(`chronos-forecasting==2.3.0`); predicts quantiles directly instead of from 20
random paths; lowest total quantile loss on every validation set; about 15 times
faster on CPU (8–9 s against 140 s for the 36-SKU validation run).

## Before and after on the test split (run once)

| Dataset · horizon | Before: t5-small WAPE (accuracy) | **After: Chronos-2 WAPE (accuracy)** | 80% band holds, before → after | Bias, before → after | Best simple baseline | Run |
|---|---|---|---|---|---|---|
| swecha-demo · 13 weeks · 3 origins · 1,404 SKU-weeks | 19.9 (80.1) | **17.8 (82.2)** | 66.5 → **79.1** | −6.9% → **−0.9%** | 22.1 (4-week mean) | [scorecard](phase3/swecha-test-final/scorecard.md) |
| sample-ethnicwear · 4 weeks · 2 origins · 3,840 | 13.7 (86.3) | **13.0 (87.0)** | 67.7 → **86.7** | −1.4% → −0.3% | 13.5 (4-week mean) | [scorecard](phase3/ethnicwear-test-final/scorecard.md) |
| m5-weekly (real) · 13 weeks · 3 origins · 76,297 ([before](m5-weekly-test/scorecard.md)) | 52.6 (47.4) | **49.1 (50.9)** | 73.1 → 73.3 | −21.7% → −14.8% | 52.0 (13-week mean) | [scorecard](phase3/m5-test-final/scorecard.md) |

Long horizons on swecha-demo (non-overlapping origins, so only 2 and 1 of them):

| Horizon | t5-small | Chronos-2 | Band before → after | Run |
|---|---|---|---|---|
| 26 weeks, 2 origins | 22.0 | **20.0** | 66.1 → 81.8 | [scorecard](phase3/swecha-long26-final/scorecard.md) |
| 52 weeks, 1 origin | **23.8** | 24.7 | 63.2 → 77.3 | [scorecard](phase3/swecha-long52-final/scorecard.md) |

At 52 weeks Chronos-2 is better up to week 13 (e.g. 15.9 vs 17.7 at weeks 2–4)
and worse at weeks 14–26 (23.7 vs 22.8) and 27–52 (26.7 vs 24.6). Its total
quantile loss is still slightly lower (8.92 vs 9.02), because the old band was
far too narrow. One origin is too little to call; it is listed under weak spots.

## A worked example

`benchmarks.harness.example` takes the first test origin (forecast made on
Monday 8 June 2026 from sales before that week) and the SKU whose error is the
median of all 36, so it is typical, not hand-picked. SKU `VV-SH-IND-M`:

| Week | Sold | t5-small forecast (range) | Chronos-2 forecast (range) |
|---|---|---|---|
| 8 Jun | 74 | 62 (53–74) ✓ | 61 (49–72) |
| 15 Jun | 73 | 59 (48–63) | 62 (49–73) ✓ |
| 22 Jun | 46 | 59 (55–63) | 61 (48–74) |
| 29 Jun | 55 | 61 (55–68) ✓ | 59 (46–72) ✓ |
| 6 Jul | 64 | 59 (47–68) ✓ | 59 (46–72) ✓ |
| 13 Jul | 87 | 59 (53–71) | 59 (46–73) |
| 20 Jul | 69 | 57 (48–66) | 58 (44–72) ✓ |
| 27 Jul | 70 | 58 (50–66) | 56 (43–70) ✓ |
| 3 Aug | 44 | 57 (43–75) ✓ | 57 (43–71) ✓ |
| 10 Aug | 66 | 58 (52–67) ✓ | 60 (45–75) ✓ |
| 17 Aug | 45 | 56 (49–67) | 61 (46–76) |
| 24 Aug | 64 | 57 (48–60) | 60 (45–76) ✓ |
| 31 Aug | 76 | 57 (53–65) | 61 (46–77) ✓ |
| **13 weeks** | **833** | **757 (−9.1%)**, range caught 5 of 13 weeks | **774 (−7.0%)**, range caught 9 of 13 weeks |

At that origin the forecast of the **whole store's weekly total** (all 36 SKUs
summed) was 95.1/100 accurate with t5-small and 94.9/100 with Chronos-2: errors
on individual SKUs largely cancel out in the total, which is what a buying plan
for the whole range mostly depends on.

## Validation: how the model was chosen

13-week horizon (4 for ethnicwear), all models on the same SKU-weeks. WAPE %;
"band" = share of actual weeks inside P10–P90 (target 80); "QL" = P10+P50+P90
pinball loss (lower is better, the proper score for a range forecast).

| Model | swecha-demo (5 origins, 2,340 pts) | sample-ethnicwear (2 origins, 3,840) | m5-weekly (3 origins, 73,827) |
|---|---|---|---|
| Seasonal naive | 25.4 | n/a (20 weeks) | 72.1 |
| 4- / 13-week mean | 27.0 (4w) | 14.3 (4w) | 58.9 (13w) |
| **t5-small (served before)** | 23.3 · band 64.3 · QL 8.72 | 15.0 · band 64.4 · QL 1.13 | 56.6 · band 74.3 · bias −18.7% |
| Chronos-Bolt small | 20.8 · band 82.7 · QL 7.31 | 14.4 · band 93.6 · QL 1.17 | 53.8 · band 79.0 · QL 4.51 |
| Chronos-2 | 20.6 · band 80.8 · QL 7.27 | 14.6 · band 91.9 · QL 1.13 | **53.1** · band 75.3 · QL 4.40 |
| **Chronos-2, cross-learning (chosen)** | **20.4** · band 82.3 · **QL 7.16** | **14.2** · band 92.4 · **QL 1.09** | 53.2 · band 73.8 · **QL 4.35** · bias −8.9% |
| Chronos-2 + conformal band calibration | 20.6 · band **70.8** | 14.6 · band 91.9 | 53.1 · band **79.9** · QL 4.41 |

Runs: [swecha](phase3/swecha-validation-models/scorecard.md),
[swecha, year-long calibration](phase3/swecha-validation-cal13/scorecard.md),
[ethnicwear](phase3/ethnicwear-validation-models/scorecard.md),
[M5](phase3/m5-validation-models/scorecard.md); the t5-small M5 row is from
[the baseline](m5-weekly-validation/scorecard.md).

## Hypotheses tested: kept or reverted

| # | Change | Result on validation | Decision |
|---|---|---|---|
| H1 | Newer foundation model (Chronos-Bolt, Chronos-2) | −2.7 to −2.9 WAPE points on swecha-demo, −0.4 to −0.8 on ethnicwear, −2.8 to −3.5 on M5; band from ~64–74% to 74–94% | **Kept** (Chronos-2) |
| H2 | Chronos-2 cross-learning within one tenant | WAPE −0.2 (swecha), −0.4 (ethnicwear), +0.1 (M5); quantile loss lower on all three; M5 bias −8.9% vs −11.0% | **Kept** |
| H3 | Conformal recalibration of P10/P90 from the tenant's own recent backtests | M5 (2+ years of history): band 75.3 → 79.9 at every horizon. swecha-demo (about a year): band 80.8 → 70.8 with 3 windows and 66.4 with 13. Mixed, so not shipped | **Reverted** from serving; code kept in the harness (`benchmarks/harness/calibration.py`). Proposal: enable only when a tenant has 104+ weeks |
| H4 | Shopify and WooCommerce demand cleaning (B1, B2, B9) | Not measurable here: no snapshot comes from a real shop. It removes cancelled, unpaid, test and refunded units, which only ever inflate demand | **Kept** (correctness fix) |
| H5 | External signals ablation (weather, Trends, FRED, Reddit, competitor prices, FDA) | **Cannot be measured.** No signal has point-in-time history: the database holds 146 Google Trends rows, all from one day. An honest ablation needs each signal as it was known at every past forecast origin | Not run. The hybrid stays a labelled scenario outside decisions |
| H6 | Indian festival / season calendar as covariates | Not run. Chronos-2 accepts known future covariates, but none of our data is real Indian sales (both local workspaces look generated; M5 is US retail). Tuning festival effects on generated data would tune to the generator | Proposal: run on the first real tenant export |
| H7 | Trained zoo models (ETS, LightGBM, N-HiTS, TFT, DeepAR, Croston) | On 2 swecha-demo origins ETS 23.4 and LightGBM 25.9 against t5-small 22.2; the deep models cannot run on 54–67 weeks of history | Not adopted; none serve (B8) |
| H8 | Intermittent-demand methods (TSB, IMAPA), hierarchical reconciliation (MinT), global LightGBM with Tweedie loss | Not run in this audit | Open; M5 shows where it matters (below) |

**Why calibration failed on swecha-demo**, so nobody re-tries it blindly. The
code is right: on simulated stationary demand it lands on 78–82% at every
horizon (scratch check; `tests/test_harness_calibrated.py` keeps a looser
version). On swecha-demo the windows it learns from (May–August) are calm, so
the raw band over-covers there and calibration narrows it, but the weeks being
forecast (November–February) are about twice as volatile (std of the weekly
total 190–219 against 80–100 in other quarters). With about a year of history
there is no same-season window to learn from. M5, with 2+ years, has one, and
there calibration works.

## By horizon and segment (test split)

swecha-demo, WAPE % / band %:

| | 1 week | 2–4 | 5–8 | 9–13 | fast sellers | medium | slow |
|---|---|---|---|---|---|---|---|
| t5-small | 17.4 / 66.7 | 18.5 / 68.5 | 18.8 / 68.8 | 21.9 / 63.3 | 16.8 / 62.2 | 20.5 / 67.5 | 31.1 / 69.7 |
| Chronos-2 | **16.8 / 75.0** | **18.4 / 76.5** | **17.8 / 80.1** | **17.7 / 80.6** | **15.2 / 79.1** | **18.2 / 78.0** | **27.6 / 80.1** |

M5 (real), Chronos-2: 38.7% one week ahead rising to 52.9% at 9–13 weeks;
smooth series 40.5%, erratic 50.4%, intermittent 61.8%, lumpy 64.6%.

## Remaining weak segments

1. **Slow and intermittent sellers.** On M5, intermittent and lumpy series sit at
   62–65% WAPE with bands holding only 68–70%; slow sellers at 88%. A zero-shot
   model has no special handling for "mostly zero" demand. This is where TSB/IMAPA
   or a count-distribution model should be tested next.
2. **Under-forecasting on real retail.** M5 bias is −14.8% on test (−8.9% on
   validation), better than t5-small's −18.7% but still systematic. A per-segment
   bias correction fitted on validation is the obvious next experiment.
3. **Beyond 13 weeks.** One 52-week origin shows Chronos-2 worse than t5-small at
   weeks 14–52. More history is needed before trusting either at that range.
4. **Short histories.** Under 26 weeks the band over-covers (87% on
   sample-ethnicwear): honest but wide.
5. **No real Indian data.** Every fashion number here comes from workspaces that
   look generated. Festival effects, monsoon seasonality and wedding-season
   peaks are untested.

## What we can honestly tell customers

- "On a typical fashion catalogue with a year or more of weekly sales, expect
  the forecast for each SKU to be off by about 15–20% of what sells over the
  next quarter, and the store-wide weekly total by about 5%." (swecha-demo test
  and example; replace with the customer's own backtest as soon as they have one.)
- "Slow sellers and items that sell a few units a week are much harder: expect
  errors of 50% or more on each one, smaller once you add them up." (M5.)
- "The shaded likely range should contain about 8 weeks in 10." (79–87% on
  test data; 73% on real slow-moving retail.)
- Do not quote 89.9%, 13.8% or 14.2% anywhere: none of them came from a
  reproducible run.

## Commands

From `backend/ml` with `HF_HUB_OFFLINE=1`. Rows labelled t5-small also need
`ML_CHRONOS_REPO=amazon/chronos-t5-small ML_ZERO_SHOT_CROSS_LEARNING=false`,
because the harness's `chronos` adapter follows the configured model, which is
now Chronos-2 (each scorecard records the repo it used).

```bash
# validation (model choice)
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models seasonal_naive,ma4,chronos,chronos_bolt_small,chronos2,chronos2_cross,cal:chronos_bolt_small,cal:chronos2,cal:ma4 --out ../../docs/audit/2026-11-16-fable/phase3/swecha-validation-models
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models seasonal_naive,chronos2,chronos2_cross,chronos_bolt_small,cal13:chronos2,cal13:chronos_bolt_small --out ../../docs/audit/2026-11-16-fable/phase3/swecha-validation-cal13
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos,chronos_bolt_small,chronos2,chronos2_cross,cal:chronos2 --out ../../docs/audit/2026-11-16-fable/phase3/ethnicwear-validation-models
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --max-validation-origins 3 --models seasonal_naive,ma13,chronos_bolt_small,chronos2,chronos2_cross,cal:chronos2 --out ../../docs/audit/2026-11-16-fable/phase3/m5-validation-models
# test (final, once)
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split test --models last_value,ma4,ma13,seasonal_naive,chronos,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/swecha-test-final
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split test --horizon 4 --step 2 --min-train 8 --n-test 2 --models last_value,ma4,chronos,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/ethnicwear-test-final
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models seasonal_naive,ma13,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/m5-test-final
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split test --models last_value,ma4,ma13,seasonal_naive,chronos --out ../../docs/audit/2026-11-16-fable/m5-weekly-test
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --protocol long --horizon 26 --models ma13,seasonal_naive,chronos,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/swecha-long26-final
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --protocol long --horizon 52 --models ma13,seasonal_naive,chronos,chronos2_cross --out ../../docs/audit/2026-11-16-fable/phase3/swecha-long52-final
# worked example
.venv/Scripts/python.exe -X utf8 -m benchmarks.harness.example --dataset swecha-demo --models chronos,chronos2_cross
```

`test_runs.log` lists every test-split run. The sample-ethnicwear entry at
11:31:52 UTC is superseded: its `chronos` column ran Chronos-2 by mistake
(the configured model had just been switched); the 11:43:11 rerun with t5-small
pinned is the one reported.
