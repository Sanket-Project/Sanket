# Live QA — Fashion scenario levers on Hybrid forecasting (sub-project E)

**Date:** 2026-11-30
**Build:** `feat/fashion-client-journey` at `04db2a6` (`/health` reported `git_sha: 04db2a6-dirty` with untracked `docs/superpowers/HANDOFF-fashion-journey.md`)
**Spec / plan:** `docs/superpowers/specs/2026-11-28-fashion-scenario-levers-design.md`,
`docs/superpowers/plans/2026-11-28-fashion-scenario-levers.md`

## Set-up

- **Isolated database.** QA ran only against `sanket_fashion_qa` (Alembic revision `0048`). `pg_stat_activity` for `sanket_app` confirmed connections to `sanket_fashion_qa` only during the run and `0` connections afterwards.
- **Stack.** `cmd /c scripts\start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180 --no-open-browser` from `.claude/worktrees/fashion-journey` (`backend` `:8020`, `ml-api` `:8002` with `amazon/chronos-2` preloaded, `arq` worker, Vite `:5180`), stopped afterwards with no `LISTENING` sockets left on those ports.
- **Workspaces.**
  - `atelier-kora-qa` (`owner.atelier-kora-qa@example.com`, 5 styles from the sub-project A fixtures + 1 QA-added Blazer variant = 26 active SKUs, `custom_horizon_weeks = 26`). Because the original A sales fixture ended on `2026-11-22` and today rolled to Monday `2026-11-30`, 72 synthetic sales rows (cloned from `2026-11-16..2026-11-22` shifted `+7 days`) were seeded into `sanket_fashion_qa` for `2026-11-23..2026-11-29` so `atelier-kora-qa` reached the `2026-11-30` forecast origin without altering the committed fixtures.
  - `atelier-kora-trial-qa` (`maya.qa@atelier-kora-example.com`, `analyst` role, 25 active SKUs across the 5 A-fixture styles) for initial 26-week horizon + scope dropdown inspection and non-owner/non-admin Trend Analysis gating.
  - Generated QA credentials stored outside the repo in scratch storage and never printed.
- **Browser.** In-app Browser pane (`browser` subagent).

## What was checked

| # | Check | Result |
|---|---|---|
| 1 | Hybrid page initial horizon & scopes (`atelier-kora-trial-qa` & `atelier-kora-qa`) | `/workspace/forecasts/hybrid` opened with `Forecast horizon (weeks)` = `26` and `Scenario setup` showing `All categories` + `Blazers`, `Dresses`, `Kaftans`, `Shirts`, `Trousers` with exact SKU counts, and `Style` filtered by selected category (`01-hybrid-initial-26w-and-scopes.png`). |
| 2 | Scoped Category + Style scenario run (`atelier-kora-qa`) | Selected `Category: Blazers (6)` and `Style: Kora Draped Linen Blazer (6)` and ran Chronos (`run_id: a5682546-4229-495a-9644-45c432f6661d`). Completed with hero meta `"26 weeks · run on Nov 30, 2026 at 12:03 · 5 SKUs · Blazers · 1 style · 6 SKUs"`, badge `"Scenario · not validated"`, and base total `2,261 units` (`02-hybrid-scoped-run-result.png`). |
| 3 | "Your assumptions" levers & hand-checked arithmetic (`atelier-kora-qa`) | Step 3 (`Your assumptions`, badge `"Your assumption · not validated"`) started empty (`"No assumptions yet..."`). Entered `20%` seasonal lift (weeks `6–9`), `15%` markdown (`from week 10`), and `50%` promotion (`week 12`). Summary updated immediately to `"With your assumptions: 2,648 units (+17.1% vs the base scenario)"` with `"Markdowns lower the price per unit; revenue is not shown here."` Hand check against `weekly_path` from DB: week 6 `86.7358 × 1.2 = 104.08` → table shows `87` → `104`; week 10 `87.1626 × (1 + 0.15 × 1.2) = 102.85` → `87` → `103`; week 12 `86.8769 × 1.18 × 1.5 = 153.77` → `87` → `154` (`03-hybrid-assumptions-active.png`). |
| 4 | Reload persistence (`atelier-kora-qa`) | Full browser reload preserved the scoped run hero (`Blazers · 1 style · 6 SKUs`), `26` horizon, all 7 lever inputs, `"With your assumptions: 2,648 units (+17.1% vs the base scenario)"`, and all 21 changed-weeks rows (`04-hybrid-assumptions-after-reload.png`). |
| 5 | Trend Analysis refresh outcome & date (`atelier-kora-qa`) | `/workspace/trends` initially showed `"Not refreshed yet"` beside the enabled `Refresh market interest` button. Clicking refresh queued `POST /api/v1/trends/company/refresh` (`202`), ingested live Google Trends evidence within ~20 s, updated the button label to `"Last updated 30 Nov 2026"`, and displayed `"Market interest updated 30 Nov 2026, 12:09."` (`05-trends-refresh-updated.png`). (The 2-minute no-data timeout message `"No new market data arrived..."` is covered by automated Vitest.) |
| 6 | Non-admin Trend Analysis gating (`atelier-kora-trial-qa`) | Signed in as `maya.qa@atelier-kora-example.com` (`analyst`); `/workspace/trends` showed `Refresh market interest` disabled, `"Not refreshed yet"`, and `"Owners and admins can refresh market interest."` (`06-trends-analyst-disabled.png`). |

## Diff review against spec (Task 6)

Reviewed `git diff cfd941c..04db2a6` (13 files changed across 5 commits: `fdcc4f4`, `aed2082`, `91e5d54`, `120609c`, `04db2a6`) against sections 1–4, error handling, and security & tenancy:
- **§1 Scope:** `HybridForecastRequest` additions in `backend/app/schemas/trends.py`; `_active_skus`, `_resolve_scope`, `GET /api/v1/forecast/hybrid/scopes`, and `latest_hybrid_run` `scope` in `backend/app/routers/hybrid_forecast.py` (`backend/tests/test_hybrid_scope.py` — 6 tests covering scopes, category, styles, both together, tenant/inactive isolation, empty/oversized 422s, and `latest` `scope` fallback). `HybridForecastRequest`, `hybridForecastApi.scopes`, `LatestHybridRun.run.scope`, Category/Style `<Select>`s, inline/toast 422 handling, `"Couldn't load categories"` fallback, and hero `meta` scope in `frontend/src/types/api.ts`, `frontend/src/api/hybridForecast.ts`, and `frontend/src/pages/HybridForecasts.tsx` (`HybridForecasts.test.tsx`).
- **§2 Your assumptions:** `ASSUMED_MARKDOWN_ELASTICITY = 1.2`, `weekFactor`, `applyAssumptions`, `hasAssumptions`, `LIMITS` in `frontend/src/utils/scenarioAssumptions.ts` (`scenarioAssumptions.test.ts` — 5 tests). `AssumptionsPanel.tsx` with badge `"Your assumption · not validated"`, `sanket.hybrid.assumptions.{industry}` persistence, changed-weeks table, reset button, and Step 3 placement in `HybridForecasts.tsx` (`AssumptionsPanel.test.tsx` — 4 tests).
- **§3 Horizon:** `industryApi.profile().effective_horizon` initial horizon + `!profile.isPending` guard on `useRouteIntent("autoRun", ...)` in `HybridForecasts.tsx` (`HybridForecasts.test.tsx`).
- **§4 Market interest feedback:** `canRefresh` owner/admin gating, `"Last updated …"` / `"Not refreshed yet"`, `waitingFrom` tracking across 120 s polling, and `"Market interest updated …"` / `"No new market data arrived…"` notices in `frontend/src/pages/TrendAnalysis.tsx` (`CompanyTrends.test.tsx` — 4 new tests).
- **Full suites before live QA:**
  - Backend `uv run pytest -q --tb=line`: `1818 passed`, `1 failed` (known pre-existing `tests/test_repository_secret_policy.py::test_operator_environment_backups_are_not_tracked`).
  - Frontend `npm run typecheck && npm run lint && npm test -- --reporter=dot`: `tsc` clean; `eslint` 0 errors, 7 pre-existing warnings; Vitest `167` test files / `995` tests passed.

## Observations outside E's plan scope

- When a workspace's sales history stops before the current Monday week (`2026-11-22` vs Monday `2026-11-30`), `ml-api` returns HTTP 422 (`"Sales history does not reach the requested forecast origin; update history or choose an explicit backtest"`), which `_fetch_ml_baseline` in `backend/app/services/hybrid_forecast.py` logs and treats as `None`, surfacing the generic `"ML baseline unavailable: the ml-api returned no forecast rows or was unreachable..."` error in the UI instead of the 422 detail.
