# Forecast evaluation harness — design

Date: 2026-11-16. Status: approved in chat ("Approve plan"). Phase 0 of the
2026-11-16 audit. Results land in `docs/audit/2026-11-16-fable/`.

## Why

Every accuracy claim in the docs is on synthetic series, and the number
customers act on comes from one model (Chronos zero-shot). Before any model or
data change, we need one frozen protocol that scores the production path and
honest baselines on the same SKU-weeks, so each later change is a before/after
on identical data.

## What it must answer

- How accurate is the forecast customers see today, by horizon and by segment?
- Does it beat seasonal naive and a moving average (Forecast Value Added)?
- Does the P10–P90 band hold about 80% of actuals?
- After a change: did the same protocol on the same data get better?

## Non-goals

- No new model, feature or calibration work (Phase 3).
- No DB writes. Snapshots are exported read-only through the production loader.
- No customer data in git. Snapshots live under `data/benchmarks/` (ignored);
  only their SHA-256 is committed.

## Layout

`backend/ml/benchmarks/harness/`, built on the existing
`benchmarks/rolling_origin.py` fold and leakage checks.

| Module | One job |
|---|---|
| `datasets.py` | Load a frozen snapshot as the canonical panel; verify its hash against `datasets.lock.json` |
| `export_snapshot.py` | Tenant → parquet through `HistoricalSalesLoader` (app role, RLS on) |
| `m5.py` | M5 daily → Monday-UTC weekly panel with price and event covariates; seeded stratified sample |
| `protocol.py` | Origins, validation/test split, horizon buckets |
| `metrics.py` | WAPE, MASE, bias, pinball, coverage, width, FVA |
| `segments.py` | Velocity tier, Syntetos-Boylan class, history length — from training history only |
| `models.py` | Adapters: `predict(train, horizon) -> [unique_id, ds, p10?, p50, p90?]` |
| `run.py` | CLI; writes `results.json` + `scorecard.md` with provenance |

Canonical panel: `unique_id, ds (Monday 00:00 UTC), y, observed`, optional
`in_stock_frac, promo, markdown, revenue`, plus a static frame
(`category, unit_price`). One row per SKU-week from the SKU's first sale to the
panel's last week; weeks with no sales row are `y=0, observed=0`, the same rule
the loader applies in production.

## Protocol

Expanding window. A cutoff is a Monday; training is `ds < cutoff`; the test
window is `[cutoff, cutoff + H weeks)`. `Fold` asserts both.

**Short protocol (H = 13), the one used for decisions.** Origins every 4 weeks.
The last 3 origins are the **test** set. **Validation** origins are those whose
whole 13-week window ends before the first test cutoff. Tuning, model selection
and calibration fitting may use validation only; test is run for the baseline
scorecard and again for the final report, never in between. Scored in buckets
1, 2–4, 5–8, 9–13 weeks ahead.

**Long protocol (H = 26 and 52), report-only.** As many non-overlapping origins
as the history allows after a 52-week minimum training window. Never used for
tuning. On swecha-demo (105 weeks) this is one 52-week origin and is labelled
indicative.

A SKU is scored at an origin only if it has the model's minimum history before
the cutoff; otherwise it is counted as omitted with a reason, as production
does. All models in one comparison are scored on the intersection of SKU-weeks,
so no model wins by omission; the per-model full-coverage score is reported
beside it.

## Metrics

- WAPE = Σ|y − p50| / Σ|y|. Undefined (null) when Σ|y| = 0.
- Bias = Σ(p50 − y) / Σ|y|.
- MASE: per-series MAE over the in-sample lag-52 seasonal-naive MAE from
  training history (lag-1 when under 104 weeks of training, stated in output),
  averaged over series; series with zero scale are excluded and counted.
- Pinball loss at 0.1, 0.5, 0.9; coverage = share of y in [p10, p90]; mean width
  relative to mean demand. Null for point-only baselines.
- FVA = seasonal-naive WAPE − model WAPE on the same rows (positive = adds value).

Reported overall and by: industry, velocity tier (volume terciles), Syntetos-
Boylan class (ADI 1.32, CV² 0.49), history length (<26, 26–104, 104+ weeks at
the cutoff; under 8 weeks is cold start and omitted by today's serving path),
and horizon bucket. Segments are assigned from training history at each origin.

## Models in the baseline scorecard

- Production path: Chronos through `ZeroShotForecaster._chronos_predict`, after
  the same `correct_censored_demand` call, context length and sample count the
  service uses. Run for the dev config (t5-small, 20 samples) and the code
  default (t5-large, 100 samples) only if the large weights are available.
- Baselines: last value, 4- and 13-week mean, seasonal naive (lag 52).
- Zoo members that run locally (Croston/SBA, ADIDA, ETS, LightGBM, N-HiTS,
  DeepAR, TFT) through their registered wrappers. A model that cannot run is
  recorded as such with the error, not skipped silently.
- The hybrid multiplier is not scored in Phase 0: there is no point-in-time
  signal history to replay. That gap is recorded in the scorecard.

## Datasets

| Name | Source | Role |
|---|---|---|
| `swecha-demo` | tenant export | real-shaped fashion, 36 SKUs × 105 weeks, stock data |
| `sample-ethnicwear` | tenant export | short history (20 weeks), 480 SKUs |
| `m5-weekly` | Nixtla mirror of M5 | 2,000 sampled item-store series × ~277 weeks, prices and events |
| `synthetic` | `benchmarks/synthetic.py` | secondary sanity check only |

Whether swecha-demo is real customer sales or generated is unconfirmed; the
scorecard says so until the owner confirms.

## Provenance and reproducibility

Every run records git SHA, dirty flag, dataset hash, library versions, model
repo and revision, seed, sample count and the command line. Sampling is seeded
and serialised the way the service does it. Two runs of the same command on the
same snapshot must produce identical JSON apart from the timestamp.

## Testing

Unit tests in `backend/ml/tests/test_harness_*.py`, written first: hand-computed
metrics, zero-denominator handling, leakage rejection, validation/test
non-overlap, segment rules on constructed series, intersection scoring, M5
day→Monday-week bucketing, snapshot hash mismatch refusal, determinism.

## Risks

- 36 SKUs is a small real sample; M5 is US retail. Neither covers Indian
  festival effects or four of the five industries. The report must say so.
- Repeatedly reading the test split would overfit to it. The CLI requires an
  explicit `--split test` and logs each use in `test_runs.log`.
