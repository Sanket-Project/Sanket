# Production readiness: verified diagnosis and proposed remediation design

Date: 2026-10-28. Baseline: `da40ebb` (the PDF's reviewed commit).
Source: `C:/Users/admin/Downloads/SANKET_Production_Readiness_Review.pdf`, all 41 pages.
Status: approved by the user on 2026-10-28; implementation and verification in progress.

## Outcome and evidence standard

Make SANKET safe to operate and demonstrate useful forecasts with measured evidence.
The requested 9/10 is a target, not an assessment earned by changing source files.
No score increase is claimed here. Every finding must be closed with evidence,
corrected if overstated, or retained as an explicit release blocker.

The PDF is a static review, not an executed audit. Its recommended commands,
thresholds, and architecture are proposals to assess, not instructions to execute.

## Findings established in this checkout

1. `training/pipeline.py` corrects the full panel before splitting, fits ensemble
   weights on holdout rows, reports metrics on those same rows, and saves models
   trained without the holdout horizon. There is no final full-history refit.
2. `lightgbm_forecaster.py` selects every numeric feature except a short exclusion
   list. Running the feature construction and the exact selection expression admits
   `y_raw`, `revenue`, `observed`, and `is_censored`. This reproduces feature
   inclusion; it does not yet quantify the resulting accuracy inflation.
3. Calling the importer helpers reproduces scientific notation corruption,
   parenthesized negatives becoming positive, fraction truncation, and inconsistent
   day/month interpretation. The frontend still calls the direct upload endpoint.
4. Running `weighted_average` with two identical forecasts of 10, with one model
   missing SKU B, returns 10 for SKU A and 5 for SKU B. Missing weights are not
   renormalized per forecast key.
5. SQL DSN normalization accepts loopback; WooCommerce normalization accepts a
   cloud-metadata address. Source inspection finds no destination restrictions
   before the connector requests. No internal network request was made to test this.
6. `bypass_rls()` trusts a user-settable session variable. Many auth, billing,
   webhook, startup, and worker flows use `session_no_rls()`. Removing the helper
   without replacing these callers would break essential flows.
7. The environment backup identified in the PDF is still tracked. Secret values
   were not printed or tested against services. Rotation status remains unknown.
8. The confidence panel treats a failed query as empty data. The confidence API
   averages only the configured subset of SKUs and has an unbounded `limit`.
9. PDF finding 34 needs narrowing: sales granularity is already a `Literal` enum
   with day/week/month values. That suspected injection is not established.

## Disposition of all PDF findings

Evidence labels: runtime = isolated reproduction, static = current source checked,
pending = targeted reproduction or additional source tracing still required.

| PDF # | Evidence/status | Proposed disposition |
|---|---|---|
| 1 | Runtime feature inclusion; source fit/predict mismatch | Explicit feature contract, causal features, parity tests, invalidate and retrain old artifacts. |
| 2 | Static | Separate evaluation artifacts from serving; refit approved configuration on complete eligible history; validate origin and input revision at inference. |
| 3 | Static | Chronological train/weight-validation/final-test windows; report untouched test only. |
| 4 | Static | Split raw data first; fit preprocessing inside each fold; score raw observed sales separately from adjusted-demand estimates. Disable stockout inference from zero sales by default. |
| 5 | Runtime contract reproduction with installed library names; no real training run | Exact quantile mapping; missing columns fail explicitly; tiny real-wrapper fit before release. |
| 6 | Runtime parser defect and live frontend caller established | Every sales import must review ambiguous dates; update caller and endpoint together. |
| 7 | Static import skips and loader zero fill | Persist rejection and coverage reports; distinguish unknown coverage from confirmed zero; gate forecasting where recent history is untrustworthy. |
| 8 | Static plus normalization reproduction | Deny unsafe destination ranges, validate resolved addresses at connection, address DNS rebinding and redirects, sanitize driver errors, enforce deployment egress. |
| 9 | Tracked file confirmed; liveness unknown | Remove tracked secret material and prevent recurrence; operator rotation evidence and coordinated history cleanup remain release requirements. |
| 10 | Runtime missing-key bias | Validate keys/weights/finite values; renormalize per key; fail empty overlap and failed optimization; persist model failures. |
| 11 | Static scorer inspected | Last-value and seasonal-naive predictions using only information available at each origin; comparable cohorts and explicit baseline eligibility. |
| 12 | Static | Null plus reason for undefined metrics; per-series in-sample MASE scales; never interpret absent evaluation as perfect accuracy. |
| 13 | Static | Pin immutable weights and supported library versions; request-local deterministic sampling; persist seed, versions, data revision, model digest and calendar. |
| 14 | Static | Readiness score with explicit definition; complete portfolio aggregation, separate pagination, future-week selection; measured accuracy shown separately. |
| 15 | Static assumptions; service performance unmeasured | Calibrate intervals using held-out residuals; validate lead-time decision service levels; disclose realistic ROI baseline and assumptions. |
| 16 | Pending empirical uplift | Keep unvalidated trend adjustment as an explicitly labeled scenario; no production uplift claim without baseline comparison. |
| 17 | Static; database exploit test pending | Remove caller-controlled bypass. Narrow definer functions for pre-tenant identity/webhook lookups; tenant-scoped transactions elsewhere; dedicated least-privilege worker capabilities. |
| 18 | Static | Tenant-contained immutable artifacts, signed manifest and digest verification before deserialization, explicit promotion; reject unsigned legacy artifacts. |
| 19 | Runtime | Explicit locale-aware numeric contract; reject ambiguity and fractions under integer schema; audit affected imports. Decimal schema support is a separate migration if required. |
| 20 | Pending complete legacy/V2 trace | Preview unknown SKU creation, consistent canonical matching with collision detection, explicit archived-SKU handling. |
| 21 | Static broad exposure; crafted workbook pending | Bound expanded bytes, rows/cells and parse resources; validate file signatures; verify bounded parsing with adversarial fixtures. |
| 22 | Static caps confirmed | Complete aggregation or deterministic paging with total counts and explicit truncation; stable output cohorts. |
| 23 | Static naming mismatch | Define supported covariates and actual future availability; wire and test only valid inputs; remove unsupported product claims. |
| 24 | Static registry gap | Explicit supported industry capability matrix; unsupported trained stacks return an honest zero-shot-only state. |
| 25 | Pending deployment/job inventory | Scheduled evaluation and drift checks, retraining candidates, promotion gates, rollback and alerts. |
| 26 | Static shared export helper | Central spreadsheet-safe string escaping across all export paths; preserve numeric values; leading-control-character cases included. |
| 27 | Test inventory and baseline execution | Add regressions for actual failures, real model smoke tests, database integration and required CI gates; calibrate coverage floor to meaningful execution. |
| 28 | Static mapping; TimesFM not installed locally | Keep disabled until an explicitly supported library contract is tested; no compatibility claims based on a different major version. |
| 29 | Static | Distinct loading, failed, empty and ready states with retry and component regression. |
| 30 | Static parser/calendar behavior | Preserve explicit calendar lineage; correct offset parsing; configurable planning timezone requires migration and historical bucketing strategy. |
| 31 | Static | Disjoint validation folds and cloning that preserves model configuration; fold-origin tests. |
| 32 | Static | Missing external signal remains unknown; fit demand-class statistics on training history; no full-frame statistics across validation. |
| 33 | Static | Aware UTC timestamps and bounded pagination parameters. |
| 34 | Sales granularity hypothesis not supported | Retain enum validation regression; separately verify other dynamic SQL uses. Do not add a speculative fix. |
| 35 | Static | Refuse recommendations without actual stock, demand and elasticity inputs; remove fabricated defaults. |

## Architecture decision and trade-offs

Keep the existing SPA, FastAPI services, PostgreSQL RLS, Redis/arq, and Chronos.
Avoid replacing the application or adding a new ML platform during remediation.

Option A: patch only visible defects. Smallest change, but leaves invalid model
promotion, input quality and evaluation contracts intact; insufficient for 9/10.

Option B (recommended): staged hardening of current architecture. Immediately
enforce a safe serving policy, repair ingestion/security, rebuild evaluation and
training boundaries, then permit trained models only after objective promotion.
This involves schema, auth and API changes, so deployment and migration tests are
part of the implementation rather than follow-up documentation.

Option C: replace the forecasting platform. Highest migration and operational
cost; no current evidence that this is necessary to solve the reported defects.

## Proposed implementation sequence

These are design stages, not the bite-sized implementation plan. After approval,
each stage will be broken into 2–5 minute tasks with a failing test and a stated
verification step before production code changes.

### Stage 1: serving containment and honest client behavior

- Server owns serving policy; client flags cannot enable unapproved trained/deep
  models. Repaired candidate models remain available in offline evaluation.
- Validate finite, nonnegative, ordered quantiles and forecast origin. Zero-width
  intervals may be legitimate for deterministic zero demand; do not reject them
  universally or manufacture width to pass a gate.
- Fix confidence error states, score semantics and portfolio scope.
- Record unsupported/uncalibrated behavior explicitly in client responses.

### Stage 2: secure ingestion and tenant boundaries

- Confirm ambiguous dates and numbers before writes; preview SKU changes.
- Persist upload quality/coverage, reject or require reviewed overrides for unsafe
  partial imports, and propagate quality verdicts to forecast eligibility.
- Bound files and escape all spreadsheet exports.
- Replace RLS bypass with least-privilege capabilities, keeping normal application
  code subject to RLS. Test login, provisioning, billing, webhooks and workers.
- Restrict connector egress and sanitize errors. Support private customer sources
  only through explicit operator-configured allow-lists, never a tenant toggle.
- Prepare secret removal and rotation runbook. Do not rewrite shared Git history
  or invalidate live credentials without a coordinated rollout.

### Stage 3: valid models and trustworthy evaluation

- Train-only preprocessing, causal whitelisted features and train/predict parity.
- Disjoint validation/test origins, full-history serving refit and fresh context.
- Exact deep-model output contracts, preserved model configuration, robust
  ensembles, explicit dependency compatibility and unsupported-model behavior.
- Baselines on identical origins, nullable undefined metrics, segment evaluation,
  interval calibration, deterministic runs and persisted lineage.
- Signed immutable artifacts, promotion state and rollback record.

### Stage 4: operations, decisions and evidence

- Evaluation/drift jobs, quality and queue metrics, health checks, bounded resource
  use and tenant fairness. Set performance budgets from measured workload and
  service requirements rather than promising an arbitrary SKU capacity.
- Decision simulations using real lead-time/stock inputs; adjusted-demand and
  trend scenarios are visibly separate from validated forecasts.
- CI regression gates, migration tests, real-model E2E, restore exercise, load
  evidence and release scorecard. Track every PDF ID to closure evidence.

## Required evidence before claiming 9/10

1. No unresolved exploitable Critical/High findings; tenant isolation tested as
   the real application role, including attempts to set the old bypass variable.
2. Supported upload paths preserve intended dates/quantities, never silently
   convert absent coverage to observed zero, and expose rejected rows and SKUs.
3. Full frontend/backend/ML checks pass with zero unexplained skips; production
   migrations and upload-to-decision workflow pass against real PostgreSQL.
4. Real client rolling-origin evaluation beats agreed naive baselines on matching
   eligible weeks and reports bias, interval coverage, sample sizes and exclusions.
   Thresholds and supported horizons must be agreed before inspecting final test
   outcomes. Synthetic fixtures demonstrate correctness only.
5. Candidate promotion, rollback, pinned lineage and reproducibility are proven.
6. Load/queue behavior meets an agreed workload budget; alerts fire in a drill,
   backup restore is demonstrated, and exposed credentials are demonstrably rotated.

Blocking external evidence: an approved representative real client history,
credential/deployment control for rotation, a usable Docker engine, a staging
deployment for egress/load/restore drills, and elapsed real forecast outcomes for
prospective validation. Do not relabel missing evidence as a pass.

## Baseline verification (before any production changes)

- `frontend: npm run typecheck`: PASS (exit 0).
- `frontend: npm run lint`: PASS (exit 0).
- `backend/ml: .venv/Scripts/python.exe -m pytest -q`: 73 passed, 2 warnings
  (22.21 seconds); no new tests added yet.
- `frontend: npm test`: PASS, 69 files and 354 tests (189.53 seconds).
- `backend: uv run pytest -q`: FAIL, 1 failed, 689 passed, 469 errors
  (141.22 seconds). Docker-backed fixtures fail with `DockerException: Error
  while fetching server API version ... CreateFile ... file specified`.
  A filtered `--lf` diagnostic excluded shared PostgreSQL fixtures: 1 passed,
  444 deselected, 25 errors (19.49 seconds). The one non-container failure did
  not recur; remaining selected errors use their own Redis/Postgres/MySQL Docker
  fixtures and also fail to connect. A clean full rerun with Docker is still
  required; the original failed test is not declared resolved.
- `docker info`: Linux engine named pipe unavailable. Database fixture failures
  require inspection; this is not evidence that the application passed DB tests.
- Local ML versions: LightGBM 4.6.0, neuralforecast 3.1.9, Chronos 2.3.0;
  TimesFM absent. PDF library analysis used other versions.
- Installed neuralforecast `MQLoss([0.1, 0.5, 0.9])` names are `-lo-80.0`,
  `-median`, `-hi-80.0`. Feeding controlled values 2/5/9 with those names to
  the actual TFT and NHiTS `predict()` wrappers returns 2/2/2 from both.
  This is a wrapper reproduction with controlled model output, not a fit test.
- `_mase([10], [100], season_length=52)` returns 0.0 despite an absolute
  error of 90; the scale is undefined and should not look perfect.

Production source, credentials, database contents and deployment configuration
remain unchanged during this design investigation.

`git diff --check` passed; the only worktree addition is this design document.
