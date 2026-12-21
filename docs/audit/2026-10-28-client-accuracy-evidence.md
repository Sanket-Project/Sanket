# Client accuracy and explanation remediation evidence

Approved design date: 2026-10-28. Final workstream verification: 2026-10-29.
Scope: plan tasks 29–34, decision explanation honesty, and containment of
unvalidated trend scenarios. Customer files and databases were not modified.
PostgreSQL tests used disposable Docker containers and the real migration chain.

## Implemented behavior

- A readiness request failure produces an announced error with retry, distinct
  from loading and genuinely empty data. The score is displayed as points out
  of 100 and explicitly described as input readiness rather than probability.
- Readiness aggregation scores the complete current/future SKU portfolio before
  limiting detail rows. The API bounds its limit; the UI discloses the number
  shown and the complete aggregate denominator.
- Forecast charts identify the nominal 80% interval and unvalidated coverage.
- CSV and forecast XLSX exports neutralize formula-leading untrusted strings,
  including leading ASCII whitespace/control characters. Genuine numeric values
  retain their numeric type. Shared CSV, signals CSV and forecast XLSX paths
  have regressions.
- Accuracy queries have stable run/result ordering, one-extra-row cap detection,
  explicit scope/truncation metadata and visible subset notices. Detail limits
  do not silently redefine portfolio summary metrics.
- Production accuracy excludes missing SKU-week observations rather than
  inventing a zero when another SKU has later sales.
- Last-complete-week and seasonal-naive comparisons use exactly the same
  eligible SKU-weeks as the forecast being compared. Missing history is
  excluded and counted. Seasonal forecasts beyond one year recurse from the
  pre-origin season. Zero-volume WAPE and perfect-baseline relative skill remain
  undefined rather than reporting a misleading zero.
- Baseline anchors precede both the forecast origin and the generation week's
  start. A Sunday-generated forecast cannot use the rest of that Sunday's sales
  as already-known baseline input.
- Comparisons expose `availability=event_time_only` and `as_of_verified=false`.
  The UI says historical availability is unverified. An event-time filter does
  not establish when a late or corrected sale became available.
- Decision badges and LLM facts use readiness points. Decision inputs record
  `uncertainty_calibrated=false`, and reasons/facts state normal-demand and
  independent-week assumptions. The service level is described as a target,
  with no claim that the same 97% service level has been achieved.
- The hybrid request schema accepts `include_alerts=false` only. The compute
  boundary also rejects a constructed/legacy request that tries to enable
  operational alerts. Responses identify `unvalidated_scenario`, and the page
  disables alerts and describes hand-set changes as assumed scenario
  contributions rather than proven demand causes.
- Hybrid snapshots carry `mode=scenario` and explicit validation status. Latest
  operational selection and explicit persisted-run reads exclude backtests,
  legacy hybrid snapshots and scenarios. Production accuracy counts scenarios
  under `unvalidated_scenario` rather than mixing their outcomes into the score.
- Onboarding's baseline button now requests the approved baseline refresh API
  and polls its persisted status. It no longer starts a trend-adjusted scenario
  and calls that the plan the team should start from.

## RED → GREEN evidence

The earlier workstream reproduced readiness, CSV, portfolio and baseline defects
before implementation; those tests remained in the shared checkout when this
agent resumed. The resumed work explicitly observed the following RED states:

1. `test_hybrid_scenario_contract.py`: 2 failures (alerts defaulted true and
   response lacked validation status). A third regression then reached the DB
   on a constructed `include_alerts=true` request rather than rejecting it.
   After schema/compute changes: 3 passed.
2. `HybridForecasts.test.tsx` and `ForecastChangeExplanation.test.tsx`: 2 failed
   because scenario labeling, disabled alerts and honest contribution wording
   were absent. These now pass.
3. Combined backend neighbors: 89 passed, 7 failed. The failures demonstrated
   scenario selection/scoring, a hybrid snapshot still labeled operational,
   a fact unit that violated the existing machine-safe unit schema, and one
   stale expected baseline dictionary after adding provenance metadata.
   Targeted fixes: 41 neighboring tests passed, then the full scoped 96 passed.
4. `StepBaseline.test.tsx` failed because the button never called operational
   `forecastsApi.refresh`. It now passes and verifies no automatic refresh on
   render and no call to the hybrid scenario API.
5. The scenario exclusion explanation regression failed (7 existing accuracy
   tests passed) because the user saw a raw reason key. It now passes with a
   plain explanation that scenarios are kept separate from production accuracy.

## Final verification

- Backend scoped command:
  `uv run pytest -q tests/test_hybrid_scenario_contract.py tests/test_forecast_readiness_contract.py tests/test_accuracy_baselines.py tests/test_forecast_accuracy.py tests/test_export_cell_safety.py tests/test_decision_engine.py tests/llm/test_explanations.py tests/test_calendar_convention.py --tb=short`
  Result: **96 passed, 2 warnings in 66.46 seconds**.
  Log: `docs/audit/2026-10-28-client-backend.log`.
- Frontend scoped command covers ForecastConfidencePanel, ForecastChart,
  ForecastChangeExplanation, ForecastAccuracy, Decisions, HybridForecasts and
  onboarding StepBaseline.
  Result: **7 files, 32 tests passed in 32.94 seconds**.
  Log: `docs/audit/2026-10-28-client-frontend.log`.
- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Ruff over eight changed application sources and four new regression files:
  `All checks passed!`.
- Mypy over eight application sources:
  `Success: no issues found in 8 source files`.
- Separate mypy and Ruff for the changed persisted-forecast selection:
  `Success: no issues found in 1 source file`; `All checks passed!`.
- Scoped `git diff --check`: PASS. Git reports existing line-ending normalization
  notices; no whitespace errors.

Warnings in tests concern Starlette/httpx and passlib/argon2 deprecations; they
are not presented as forecast validation. Full-repository integration and final
diff review are owned by the primary agent.

## Remaining release gates and limits

- The Jahnavi transaction dataset was explicitly confirmed by the user to be
  generated/simulated. It cannot substantiate real-client accuracy.
- Bands and safety-stock mathematics have not been calibrated against real
  held-out demand. Independent weekly errors and normal marginals remain
  assumptions. Decision-level service simulations and realistic ROI policy
  comparisons remain required before those claims can be made.
- Historical-sale records do not expose an immutable ingestion/as-of snapshot
  for reconstructing old baseline availability. Until origins have immutable
  revisions or frozen baseline predictions, these comparisons cannot gate model
  promotion as historically available baselines.
- Positive trend uplift has not demonstrated measured predictive improvement.
  Containment and scenario labeling are repaired; empirical uplift is not proven.
- Old queued hybrid jobs containing `include_alerts=true` need worker lifecycle
  handling so schema rejection is recorded as a failed job rather than leaving
  it pending. This was reported to the primary agent; worker ownership is in the
  security/primary workstream.
- Ingestion new-SKU consent UI was independently inspected: it presents the new
  codes/count, requires explicit consent, clears consent after mapping edits,
  and keeps confirm disabled until review. No edits made to ingestion-owned UI.
- A source review found that zero-shot live origins may still follow stale
  `panel.last_week`; the primary agent was notified to verify/reject a live
  forecast whose first week is already in the past. No ML edits made here.

These changes establish scoped correctness and honest presentation. They do not
by themselves establish a 9/10 production-readiness rating.

## Follow-up: planning and calendar typing (2026-10-29)

The full backend mypy run recorded in `2026-10-29-backend-mypy.log` exposed
existing SQLAlchemy-expression and optional-value typing errors in planning
services and routers. The shared `week_bucket` annotation now accepts
`SQLColumnExpression[Any]`, including ORM attributes; the emitted UTC SQL is
unchanged. Location category results use SQLAlchemy's `.tuples()` typing filter.
Freshness, expiry, and optional margin checks explicitly expose the same
non-null invariants to mypy. Coverage rows/rates have explicit annotations, and
network decision enums retain their runtime values through typing-only casts.
No absent value was replaced with a fabricated numeric value.

Verification after the changes:

- `uv run mypy app/core/calendar.py app/services/coverage.py
  app/services/location_forecast.py app/services/onboarding_readiness.py
  app/services/network_decisions.py app/routers/locations.py
  app/routers/decisions.py app/routers/anomaly.py`: **no issues in 8 files**.
- Ruff check of those same files: **all checks passed**.
- PostgreSQL-backed coverage, location splitting, network allocation/transfers,
  location API/ledger, and UTC-calendar tests: **60 passed, 1 warning**, 82.34s.
  Log: `2026-10-29-planning-type-neighbors.log`.
- Decision expiry and readiness tests: **15 passed, 1 warning**, 33.59s.
  Log: `2026-10-29-decision-type-neighbors.log`.

The observed failures were static typing failures; these changes preserve
runtime behavior and were checked against existing integration regressions.
Onboarding readiness and the anomaly router have no dedicated tests in the
current suite; the shared calendar SQL contract and the primary agent's full
backend run provide their broader verification. The warnings above concern
passlib's deprecated argon2 version lookup. Source is frozen for final whole-repo
verification; no new forecasting-accuracy or calibration evidence is implied.

The final two location-service typing errors were narrowed without changing
behavior: `blend_shares` now states the existing `sku is None` invariant in its
zero-evidence guard, and `sync_locations` casts the known INSERT result to
`CursorResult[Any]` before reading `rowcount`. Scoped mypy (2 files), Ruff, and
diff checks passed. Existing forecast-split and location-service regressions:
**15 passed in 18.43s**, recorded in
`2026-10-29-location-type-neighbors.log`. The RED evidence is the remaining
union-attribute/rowcount errors in `2026-10-29-backend-mypy.log`.
