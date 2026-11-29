# Live QA — one set of planning settings (sub-project C)

**Date:** 2026-11-30
**Build:** `feat/fashion-client-journey` at `8a45a4f` (`/health` reported `git_sha: 8a45a4f-dirty` with untracked `docs/superpowers/HANDOFF-fashion-journey.md` and staged `__qa__/` during QA)
**Spec / plan:** `docs/superpowers/specs/2026-11-28-one-set-of-planning-settings-design.md`,
`docs/superpowers/plans/2026-11-28-one-set-of-planning-settings.md`

## Set-up

- **Isolated database.** QA ran only against `sanket_fashion_qa` (Alembic revision `0048`). `pg_stat_activity` for `sanket_app` confirmed connections to `sanket_fashion_qa` only.
- **Stack.** `cmd /c scripts\start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180 --no-open-browser` from `.claude/worktrees/fashion-journey`, stopped afterwards and confirmed no listeners remained on those ports.
- **Workspaces.**
  - `atelier-kora-c-qa` (created via `app.services.workspace.create_tenant` for fresh onboarding Step 3 defaults, catalogue-only failure → sales auto-retry, and later seeded with location tags on its 1,303 sales + `atelier-kora-stock.csv` for non-zero location-scoped Inventory attention checks).
  - `atelier-kora-qa` (from sub-project A: 26 SKUs, 1,303 sales without location column, 75 stock rows, 50 open decisions, `settings["planning"]` unset).
  - `atelier-kora-trial-qa` (from sub-project B: legacy saved `settings["planning"]` with `calendar.horizon_weeks = 13`, `default_service_level = 0.95`, `review_cadence = "weekly"`).
  - Generated QA credentials stored outside the repo in scratch storage and never printed.
- **Files.** Synthetic CSVs from `docs/audit/2026-11-28-fashion-catalog/fixtures/` were staged temporarily in untracked `frontend/public/__qa__/` for browser upload and deleted afterwards.
- **Browser.** In-app Browser pane (`browser` subagent).

## What was checked

| # | Check | Result |
|---|---|---|
| 1 | Onboarding Step 3 unsaved defaults (`atelier-kora-c-qa`) | After catalog-only Step 2 import (`25/25 rows in 5 styles`), Step 3 showed `Forecast horizon (weeks)` = `26`, `Service level (%)` = `97`, `How often you place orders` = `Every month`, and `"Weeks run Monday to Sunday."` None of `Fiscal year starts`, `Planning period`, `Week starts on`, or `Min. history (weeks)` were present (`01-onboarding-step3-defaults.jpg`). |
| 2 | Settings → Industry Planning card & Focus Profile (`atelier-kora-qa`) | Planning card appeared above Focus Profile showing `"Not saved yet — these are the values ordering uses today."`, `26` / `97` / `Every month`, and `"Weeks run Monday to Sunday."` Focus Profile had no horizon input (`#focus-horizon` absent) (`09-settings-industry-planning.jpg`). |
| 3 | Legacy saved settings compatibility (`atelier-kora-trial-qa`) | `GET /api/v1/planning/config` and Settings → Industry showed `26` weeks (ignoring legacy `calendar.horizon_weeks = 13`), `95` %, `Every week`, and no `"Not saved yet"` notice (`saved: true`). |
| 4 | Saving 95 % weekly changes decision inputs (`atelier-kora-qa`) | Saved `95` % and `Every week` in Settings → Industry, clicked `Recompute from latest forecast` on Decisions. Open queue updated from `50` (`25` POs · `2,430` units) to `47` (`23` POs · `1,138` units); expanded `AK-BLZ-IVO-M` working showed `Service-level target: 95% (z = 1.6449)`, `Review cycle: 7 days`, `54` units (`10-decisions-after-95-weekly.jpg`), and `recommendations.inputs` in PostgreSQL recorded `service_level = 0.95`, `review_period_days = 7`. |
| 5 | Forecasts workspace horizon (`atelier-kora-qa`, `atelier-kora-trial-qa`) | Both workspaces opened Forecasts with `"26w · your plan"` selected (`4w`, `8w`, `12w`, `26w · your plan`) and hint `"26 weeks is your workspace's planning horizon. Change it in Settings → Industry."` (`07-forecasts-workspace-horizon.jpg`). |
| 6 | Dashboard count equals Decisions total (`atelier-kora-qa`) | Dashboard headline read `"Good morning, Ananya — 50 decisions need you"` with `Orders due: 25 · 2,430 units` (`05-dashboard-decision-count.jpg`), matching `/workspace/decisions` (`50` total open decisions, `Orders to place: 25`, `2,430 units`) (`06-decisions-queue-total.jpg`). |
| 7 | Inventory filter counts & location-scoped status (`atelier-kora-qa` & `atelier-kora-c-qa`) | On `atelier-kora-qa` (sales without location column), filter counts honestly read `Needs stock (0)`, `Overstock (0)`, `Missing data (25)` matching warehouse cards (`08a-inventory-missing-data-counts.jpg`). On `atelier-kora-c-qa` (located sales + 75 stock rows), `Mumbai Central Warehouse` showed `Needs stock (20)`, `Overstock (0)`, `Missing data (0)` matching its warehouse card; filtering to `Needs stock (20)` returned `20` SKUs (`16` `"Needs stock soon"`, `4` `"Running low"`, `0` `"Enough stock"`/`"Overstock"`/`"Missing data"`) (`08b-inventory-needs-stock-filtered.jpg`). |
| 8 | Derived revenue readiness & outdated failure auto-retry (`atelier-kora-c-qa`) | After catalog-only onboarding, Step 5 / `/workspace/forecasts` showed `"Cannot zero-shot forecast: no SKU has the 8 weekly observations..."` (`02-forecasts-catalogue-only-fail.jpg`). Uploading `atelier-kora-sales.csv` (1,303 rows, `Price` + `Qty`, no `Revenue` column) via CSV Upload showed `"Revenue by date (price × quantity): ready"` (`03-sales-import-derived-revenue.jpg`). Navigating back to `/workspace/forecasts` without clicking Retry cleared the outdated error automatically and triggered + completed a 26-week forecast for 25 SKUs (`04-forecasts-auto-retry-recovered.jpg`). |

## Diff review against spec (Task 13 Step 2)

Reviewed `git diff 8405be2..HEAD` (42 files changed across 12 commits) against sections 1–9, error handling, and security & tenancy:
- **§1–2:** Flat `/planning/config` backed by `IndustryProfile.custom_horizon_weeks` and `Tenant.settings["planning"]`; `decision_builder.load_policy` reads `settings["decisions"]` → `load_planning_rules` → defaults (0.97, 28 days) (`test_planning_config.py`, `test_planning_policy.py`, `test_decision_engine.py`, `test_inventory_coverage.py`).
- **§3–4:** Shared `PlanningSettingsForm` used by `StepCalendar` and `PlanningCard`; `FocusProfileCard` horizon input removed; `Forecasts.tsx` uses `industryApi.profile().effective_horizon` (`StepCalendar.test.tsx`, `PlanningCard.test.tsx`, `FocusProfileCard.test.tsx`, `Forecasts.horizon.test.tsx`, `Forecasts.test.tsx`).
- **§5–9:** Derived revenue in `sales_readiness` (`test_analytics_readiness.py`); SQL urgency sort, all-row totals, and `total` field in `GET /decisions`, Dashboard headline, and Decisions pagination caption (`test_decision_list_counts.py`, `PlanningBriefDashboard.test.tsx`, `Decisions.test.tsx`); `stock_attention.location_attention` shared by `inventory_overview` (location-scoped `attention_counts`) and `warehouse_summary` (`test_stock_attention.py`, `Inventory.test.tsx`); `refresh_outdated` flag and one-shot auto-retry (`test_refresh_outdated.py`, `test_persisted_forecasts.py`, `usePersistedForecast.test.tsx`).
- **Timing check deviation (Task 5 Step 4):** On a synthetic 2,000-SKU × 2-location tenant in isolated Docker PostgreSQL (`sanket_app`), `inventory_overview(..., attention="all")` median latency increased from `108.7 ms` to `993.2 ms` (`9.14×` slower) because computing `attention_counts` runs `coverage()` for all `scope_ids` rather than only the 25-SKU page (`attention="needs"` was `935.6 ms` before vs `1091.3 ms` after). Per user confirmation (option 1), Task 5 was committed as designed.
- **Full suites before QA:**
  - Backend `uv run pytest -q`: `1790 passed`, `1 failed` (known pre-existing `tests/test_repository_secret_policy.py::test_operator_environment_backups_are_not_tracked`).
  - Frontend `npm run typecheck && npm run lint && npm test`: `tsc` clean; `eslint` 0 errors, 6 warnings (5 pre-existing + 1 `react-refresh/only-export-components` on `Forecasts.tsx` `horizonOptions` export); Vitest `162` test files / `969` tests passed.

## Observations outside C's plan scope

- In `inventory_overview.py`, `base` is constructed before `predicates.append(Sku.id.in_(matching))`, so `total_skus` (and the footer `"1–25 of 25 matching SKUs"`) reflects the pre-attention-filter SKU count (`25` even when `Needs stock (20)` shows 20 rows or `Needs stock (0)` shows 0 rows).
- On `/workspace/inventory`, the `"Import stock"` modal (`ImportModal`) requires exact `sku_code`/`on_hand_units` headers (whereas `/workspace/integrations` → `CSV Upload` → `Inventory levels` maps `SKU,Available,Warehouse`).
- `frontend/e2e/planning-fixture.ts` line 153 still stubs the old nested `/planning/config` shape (checked during diff review; Playwright E2E belongs to sub-project F).
