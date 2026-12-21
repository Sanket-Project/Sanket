# SANKET production-readiness remediation

Assessment date: 2026-10-29. Reviewed baseline: `da40ebb`.
Design approved on 2026-10-28. Implementation remains in the working tree for review.

## Outcome

Substantial engineering repairs have been implemented and exercised. **A 9/10
production-readiness rating is not established. General production remains a
NO-GO until the remaining evidence and operational gates below are satisfied.**

This is an evidence-based conclusion, not a claim that changing code establishes
forecast quality. The user confirmed the Jahnavi Silks transaction history is
generated/simulated. It was used only in a standalone diagnostic, never imported
into a production database or represented as real-client accuracy.

The serving API now permits Chronos only. A client flag cannot enable trained
pickles or unsupported TimesFM. Trained candidates remain offline, even after
the training repairs. Historical scenarios cannot create operational alerts or
enter operational planning and production-accuracy cohorts.

## Main repairs

- Training uses separate chronological train, ensemble-validation and final-test
  windows. Preprocessing is fitted inside the relevant training window. Unknown
  coverage is refused rather than becoming zero-demand training truth.
- LightGBM sees generated causal history/date features, never arbitrary numeric
  loader columns, contemporaneous revenue or `y_raw`. Early stopping selects
  capacity, then boosters and candidate context are refit using full eligible
  history. Missing model initialization/fit/predict/backtest fails the candidate.
- Ensemble alignment preserves the union of keys and renormalizes available
  model weights per key. Invalid weights, duplicate model names, empty overlap,
  nonfinite/invalid quantiles and failed optimization are rejected.
- TFT/NHiTS/DeepAR output mapping requires exact supported library columns.
  Missing quantiles cannot collapse into an arbitrary first column. TFT/NHiTS
  use a chronological validation window and early stopping. Crossed intervals
  fail explicitly. They are not promoted by passing a wrapper smoke test.
- Validation folds are disjoint and preserve model parameters. Undefined metrics
  return unavailable values. MASE uses training scales rather than heldout truth.
- Chronos sampling is repeatable under concurrent requests and restores RNG
  state. Model weights use immutable commits. Neuralforecast, Chronos and
  LightGBM direct dependencies are pinned to the exercised versions. Runs record
  model/library versions, seed, sample count, input digest and calendar lineage.
- Live and cached forecasts must match the requested/current origin. An old
  history cannot produce an all-past run labeled live; explicit backtests remain
  available.
- Candidate directories have unique identities and exclusive creation. Artifact
  loading requires tenant/industry containment, a signed manifest, complete file
  digests, trusted promotion state and a current origin before deserialization.
  Deserialization uses the verified bytes to avoid reopening a substituted file.
- Import parsing preserves signs/exponents and refuses ambiguous numeric text,
  nonfinite values, fractional integer quantities, inconsistent dates and malformed
  optional values. Ambiguous date order needs review. Invalid sales files fail
  atomically, including any catalogue writes.
- New SKU creation requires explicit reviewed consent. Case variants resolve to
  the existing code, collisions require repair, and archived products stay archived.
  Shared file preflight bounds compressed/expanded bytes, cells, dimensions and
  archive content; safe XML parsing rejects entity and sparse-coordinate abuse.
- Unknown weekly coverage is excluded from served forecasts and accuracy rather
  than inferred from another SKU's sales. Accuracy has comparable naive baselines,
  deterministic bounded cohorts and visible truncation. Baselines disclose that
  historical as-of data availability is not independently proven.
- Readiness scores are labeled as scores out of 100, separated from measured
  accuracy. Failed requests have error/retry states. Portfolio summaries cover
  eligible future SKUs before detail pagination. Interval and safety-stock/service
  assumptions no longer read as validated guarantees.
- CSV/XLSX exports neutralize spreadsheet formulas while preserving numeric
  values. Hybrid adjustments are explicitly unvalidated scenarios; onboarding
  requests the operational baseline instead of the experimental hybrid route.
- Migration 0040 makes the old bypass GUC ineffective. Pre-tenant operations use
  narrow identifier-only definer capabilities. A NOLOGIN, non-superuser owner has
  column-limited grants. Schedulers get identifier discovery only through a
  separately configured role; all work then uses tenant-scoped sessions.
  Backend and ML startup guards reject unsafe runtime role configurations.
- SQL/WooCommerce connectors block unsafe IPs, mixed unsafe DNS, DSN redirection
  options and redirects. Sockets use pinned public IPs while preserving TLS
  hostname verification. User-visible errors do not disclose driver credentials.
- The tracked environment backup was removed from the index, preserved locally
  for the operator, and ignored. This does **not** rotate historical credentials.
- Markdown planning refuses missing actual stock, demand, elasticity and salvage
  inputs instead of inventing economics. Existing lint/type failures encountered
  during the final checks were investigated and corrected without adding global
  suppressions or numeric fallback values.

## Verification

Final consolidated command results are recorded here as they finish. Detailed
RED/GREEN evidence and scoped integration results are in the workstream reports.

| Check | Actual result |
|---|---|
| Frontend typecheck | PASS |
| Frontend lint | PASS |
| Frontend tests | 365 passed, 73 files |
| Frontend production build | PASS; existing large-chunk warning remains |
| ML full suite | 123 passed, 5 dependency/deprecation warnings |
| ML Ruff | PASS |
| ML focused mypy | PASS on seven core modules, imported dependencies skipped |
| Backend first full run | 1299 passed, 1 Hypothesis generation-speed health check failed under concurrent load |
| Exact allocation seed rerun | 9 passed in 0.55 seconds; no safeguards disabled |
| Backend final isolated full run | Pending final run |
| Backend full Ruff | PASS after cleanup |
| Backend full mypy | PASS: no issues found in 220 source files |
| Real PostgreSQL ML-role guard | PASS: application role accepted, superuser rejected on a freshly migrated disposable database |
| Diff whitespace/error check | PASS at latest review; final check required |

Security verification includes 203 real-database/integration tests and a further
26 guard regressions. Ingestion verification includes 187 tests and 12 uploader
tests. Client/scenario verification includes 96 backend tests and 32 frontend
tests. These overlap the consolidated suites and must not be added together as
independent test totals.

Independent spec/quality review found and drove further regressions for skipped
model failures, unconfirmed training targets, artifact overwrite collisions,
fold preprocessing parity, stale live origins, ambiguous legacy email signup,
scheduler overgrants and terminal queued-job redelivery. No additional Critical/
High issues were reported in the final scoped artifact/determinism/training review.

## Actual model diagnostics

`2026-10-28-simulated-forecast-diagnostic.json` records real Chronos execution on
the user-confirmed simulated transaction file: 34,370 transaction rows, 33,000
Sale rows, 1,199 SKUs, three origins, a two-week horizon and 20 samples. Each
origin selected up to 12 SKUs using training-only volume and confirmed complete
history. Unknown test weeks were excluded identically for all compared models.

| Origin | Scored SKU-weeks | Chronos WAPE | Last-value WAPE | Four-week average WAPE | Nominal 80% interval coverage |
|---|---:|---:|---:|---:|---:|
| 2026-08-31 | 21 | 48.15% | 67.50% | 53.44% | 61.90% |
| 2026-09-14 | 23 | 41.04% | 52.00% | 39.67% | 73.91% |
| 2026-10-05 | 23 | 62.86% | 58.76% | 62.11% | 69.57% |

Repeated real-model calls were identical. Chronos did not consistently beat the
simple baselines. Six months cannot support a 52-week seasonal-naive comparison.
Small simulated cohorts and these coverage results cannot establish calibration
or real-client skill. No threshold or winner was chosen using these test results.

`2026-10-28-deep-wrapper-smoke.json` records actual two-step fits of TFT and NHiTS
on 20 synthetic series. Both libraries emitted the expected named quantiles.
NHiTS returned 40 valid, positive-width predictions. The minimally trained TFT
had crossed heads and was explicitly rejected. This is evidence that the guard
works, not evidence that TFT is ready or that model quality has been validated.

## Disposition of all 35 PDF findings

“Repaired” means the described code behavior has regression evidence, not that
deployment, client accuracy or every downstream product improvement is complete.

| PDF ID | Disposition |
|---|---|
| 1 | Repaired causal LightGBM contract and fit/predict parity; old artifacts not served. |
| 2 | Full-history refit, current-origin guards and candidate metadata; trained API serving contained. |
| 3 | Separate ensemble-validation/final-test windows; test metrics do not fit weights. |
| 4 | Split-first/fold-local correction; missing availability is not a stockout by default. |
| 5 | Exact wrapper contracts and explicit invalid-output rejection; deep production validation remains open. |
| 6 | Ambiguous direct-upload dates require review; file date order cannot vary silently by cell. |
| 7 | Atomic invalid imports, missing-week forecast omissions, accuracy/ROI exclusions; source completeness still needs confirmation. |
| 8 | Connector destination/socket/TLS defenses repaired; staging egress/TLS drill remains open. |
| 9 | Tracked backup removed/prevented; credential rotation and coordinated history cleanup remain OPEN. |
| 10 | Key renormalization, weight/optimizer validation and strict required-model failures repaired. |
| 11 | Comparable baselines added; immutable historical as-of availability and real-client evaluation remain OPEN. |
| 12 | Undefined metrics unavailable; MASE uses training scales; no pooled heldout denominator. |
| 13 | Served seed/weight pinning/lineage and direct contract dependencies repaired; complete image/dependency reproducibility still requires deployment verification. |
| 14 | Readiness semantics, full future portfolio and error states repaired; empirical score calibration remains OPEN. |
| 15 | Unsupported guarantees removed; interval calibration, correlated-error/lead-time service validation and realistic policy evaluation remain OPEN. |
| 16 | Unvalidated hybrid scenarios isolated from alerts, planning and production accuracy; measured uplift remains OPEN. |
| 17 | Migration 0040/capabilities and startup guards repaired; apply/provision/validate deployment before release. |
| 18 | Signed digest inventory, scope/current-origin/promotion checks and verified-byte loading repaired; managed registry/promotion operations remain OPEN. |
| 19 | Ambiguity/fraction/nonfinite corruption refused; decimal-quantity support remains an explicit product/schema decision. |
| 20 | Reviewed new-SKU consent, canonical case/collision checks and archive preservation repaired. |
| 21 | Shared resource/content preflight repaired and adversarial fixtures exercised. |
| 22 | Deterministic caps, explicit scoring scope and visible truncation repaired. |
| 23 | Full promotion/price/holiday/static-covariate modeling remains OPEN; served Chronos does not acquire these capabilities from these repairs. |
| 24 | API serves zero-shot for accepted industries; additional trained verticals remain unsupported/unpromoted. |
| 25 | Automated drift/evaluation/retraining/promotion and operational alerts remain OPEN. |
| 26 | Central formula protection applied to exports with regressions. |
| 27 | Regression coverage greatly expanded and checks exercised; real-model E2E, CI image evidence and coverage-floor policy still need completion. |
| 28 | Unsupported TimesFM blocked from serving; a supported versioned contract remains OPEN. |
| 29 | Separate failed/empty/readiness states and retry repaired. |
| 30 | UTC calendar remains explicit; configurable workspace timezones remain OPEN. |
| 31 | Fold overlap and parameter loss repaired. |
| 32 | Target-derived/full-frame statistics excluded from LightGBM; remaining unused signal-feature cleanup is OPEN. |
| 33 | Confidence limit bounded; remaining legacy naive UTC calls are recorded as cleanup, not a release-quality proof. |
| 34 | Sales granularity already enum-validated; the PDF's tentative injection hypothesis was not established. |
| 35 | Invented markdown inputs removed; unavailable-input reason replaces fabricated recommendations. |

## Gates required for a defensible 9/10 assessment

1. Obtain representative, consented **real** dated SKU history. Freeze evaluation
   definitions and supported horizons before opening final-test results. Compare
   equal eligible cohorts against last-value, moving-average and (when enough
   history exists) seasonal-naive. Publish sample sizes, bias, skill and exclusions.
2. Calibrate intervals and test decision service levels using real heldout demand,
   lead-time and stock inputs. Do not turn the nominal interval or readiness score
   into a probability of correctness. Prospective performance needs elapsed time.
3. Preserve immutable input/as-of snapshots and real/synthetic provenance. Current
   event-time filtering alone cannot prove what late/corrected sales were known
   at an old forecast origin. Keep simulated histories out of production scoring.
4. Rotate the exposed historical token/database credentials, verify revocation,
   and coordinate history cleanup. The local backup remains available to the
   operator; do not accidentally deploy it or print its values.
5. Apply migration 0040 with migration credentials and deploy its callers together.
   Provision the least-privilege `SCHEDULER_DATABASE_URL` secret. Configure an
   artifact signing key through secret management if offline artifacts are used.
   Run staging auth/provider/webhook/queue smoke checks. Downgrading to 0039
   restores the unsafe bypass and is not a safe rollback with customer traffic.
6. Prove public connector TLS/egress behavior in staging, run representative
   multi-tenant queue/load tests, validate backup restoration and rehearse failure
   recovery. Unit tests and local disposable databases do not establish these.
7. Implement and exercise scheduled evaluation/drift/retraining, alerting and
   promotion/rollback governance. No model should be promoted merely because it
   exists, has a signature or achieved an attractive synthetic metric.
8. Finish supported capability/UX contracts (covariates, timezone/quantity needs,
   trained industry coverage), CI/image/real-model E2E and dependency/coverage
   policy, then reassess from the collected evidence.

## Supporting evidence

- `2026-10-28-production-readiness-design.md` and `...-plan.md`.
- `2026-10-28-ingestion-evidence.md`.
- `2026-10-28-security-evidence.md`.
- `2026-10-28-client-accuracy-evidence.md`.
- `2026-10-29-ml-full.log`, `...-backend-full.log`, `...-frontend-*.log`.
- `2026-10-28-simulated-forecast-diagnostic.json` and `...-deep-wrapper-smoke.json`.

No production deployment, credential rotation, real-client accuracy certification,
shared-history rewrite or 9/10 signoff was performed.
