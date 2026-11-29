# One set of planning settings (sub-project C)

**Date:** 2026-11-29
**Status:** design delegated to Claude on 2026-11-29 (the user asked for the C–F plans to be
written and handed to a coding model); the user's go-ahead on the C–F decisions is recorded
when they hand over the prompt in `docs/superpowers/HANDOFF-hydrogen.md`
**Branch:** `feat/fashion-client-journey` (worktree `.claude/worktrees/fashion-journey`)

## Where this comes from

The Atelier Kora walkthrough found that the numbers a planner sets and the numbers SANKET uses
disagree, and that counts on different pages disagree with each other. C makes every planning
setting real, stored once, shown the same everywhere, and makes the cross-page counts agree.

## What the code does today (confirmed 2026-11-29)

1. **Step 3 shows 13 weeks for fashion.** `GET /planning/config` always returns a config
   (`load_planning_config` falls back to `PlanningConfig()` with `horizon_weeks=13`), and
   `StepCalendar` treats any response as saved, so it overwrites the industry horizon (26 for
   fashion) it had just seeded.
2. **Nothing reads the planning settings.** `settings["planning"]` is written by
   `PUT /planning/config` and read by nothing else in `backend/app`. Fiscal year start,
   planning period, week start, minimum history, service level and review cadence are stored
   and ignored. Weeks are fixed Monday–Sunday everywhere (`app/core/calendar.py`).
3. **Ordering ignores what the planner chose.** `decision_builder.load_policy` reads
   `settings["decisions"]` (nothing writes it) and otherwise uses 97 % service level and a
   28-day review period, while onboarding shows 95 % and weekly.
4. **Two horizon controls, two stores.** Onboarding writes `settings["planning"].calendar.
   horizon_weeks`; Settings → Industry → Focus Profile writes `IndustryProfile.
   custom_horizon_weeks` (the one hybrid forecasting and release admin read). `Forecasts.tsx`
   ignores both and hard-codes per-industry presets (fashion "recommended" 12 w, registry 26 w)
   and a fashion hint "12w — matches seasonal sell-through planning cycle".
5. **Revenue looks unavailable when the importer derived it.** `sales_readiness` checks the
   mapped headers for a literal `revenue` field; the importer computes revenue as
   price × quantity when only a price column exists (`file_import.py`, `revenue = price * qty`).
6. **Dashboard says 20 decisions, Decisions says 25 orders.** The Dashboard lists open
   decisions with `limit=20` and prints the page length; the list endpoint computes `count` and
   `totals` over the page; it also takes the newest rows before sorting by urgency, so a
   limited page can miss the most urgent decision.
7. **"Needs stock" disagrees with the rows it shows.** `inventory_overview` matches a SKU when
   *any* of its locations is critical/low, ignoring the location filter, and uses the raw
   coverage status; the page labels each location with `storeStatus` (unknown when there is no
   cover figure; healthy when weekly demand is zero). The filter shows no counts.
8. **Dashboard says "Upload sales history" when sales exist.** The empty forecast copy is the
   same whether or not history is present.
9. **A failed forecast blocks retries after new data.** `usePersistedForecast` never
   auto-retries once the latest job is `failed`, and shows its error until a manual retry —
   even after an import changed the forecast inputs.

## Goal

What a planner sets in onboarding or Settings is what ordering and forecasting use; there is
one place to change each setting; settings that do nothing are not offered; every page counts
the same thing the same way.

## Decisions (made for the user under delegation)

- **C-D1 — Only real settings are offered.** The planning settings are forecast horizon,
  service level and review cadence. Week start, planning period, fiscal year start and minimum
  history are removed from the forms (weeks are Monday–Sunday everywhere; the form states it).
  Stored legacy values are ignored, not migrated.
- **C-D2 — The engine's defaults become the shown defaults.** Until a workspace saves its
  settings, they read service level 97 % and review "Monthly (every 4 weeks)", which is what
  ordering already uses (28 days). Nobody's order quantities change until someone saves a value.
  Review cadence maps to days: weekly 7, every two weeks 14, monthly 28.
- **C-D3 — Horizon is stored once,** in `IndustryProfile.custom_horizon_weeks` (1–52 weeks).
  The planning API reads and writes it there; the Focus Profile card loses its duplicate horizon
  input; the Forecasts page opens at the workspace horizon.
- **C-D4 — Explicit `settings["decisions"]` keys still win** (kept for operators and tests),
  then the planning settings, then the defaults.

## Design

### 1. Planning settings API (`/planning/config`)

`PlanningConfig` becomes flat:

```json
{ "horizon_weeks": 26, "service_level": 0.97, "review_cadence": "monthly",
  "industry_default_horizon_weeks": 26, "saved": false }
```

- `GET`: `horizon_weeks` = `resolve_effective_config(...).effective_horizon`;
  `service_level`/`review_cadence` from `settings["planning"]` (new flat keys, or the legacy
  `rules.default_service_level`/`rules.review_cadence`), else C-D2 defaults;
  `saved` = `"planning"` key present in settings; `industry_default_horizon_weeks` from the
  registry.
- `PUT` (owner/admin) body `{horizon_weeks?, service_level?, review_cadence?}` (each optional):
  horizon goes to the industry profile (creating the row as `PUT /industry/profile` does);
  the other two to `settings["planning"] = {"service_level", "review_cadence"}`. Returns the
  `GET` shape with `saved: true`.
- Validation: horizon 1–52, service level 0.50–0.999, cadence one of
  `weekly | biweekly | monthly`.

### 2. Ordering uses the settings

`load_policy(settings)`: `service_level` and `review_period_days` come from
`settings["decisions"]` keys if present (C-D4), else from the planning settings
(saved or C-D2 default). Everything else in `PolicyConfig` is unchanged. All six callers
(`buying_sheet`, `decisions`, `scenarios`, `coverage`, `decision_builder.refresh`,
`forecast_board`) get it for free.

### 3. One settings form, two places

`PlanningSettingsForm` (new component) edits the three settings with plain labels:
"Forecast horizon (weeks)" with the hint "How far ahead each plan looks. Apparel & Fashion
usually plans 26 weeks."; "Service level" as a percentage input (50–99.9 %) with the hint
"How often you want to have stock when a customer asks. Higher means more stock.";
"How often you place orders" (Every week / Every two weeks / Every month). A line under the
form: "Weeks run Monday to Sunday."

- Onboarding Step 3 (`StepCalendar`) renders it and saves through `PUT /planning/config`.
- Settings → Industry gets a "Planning" card with the same form and a Save button, above the
  Focus Profile card. The Focus Profile card's horizon input is removed.

### 4. Forecasts page horizon

`ChronosForecastPage` starts at the workspace horizon (`industryApi.profile().effective_horizon`),
marks it "Your plan" in the presets (adding it if it is not one of them), and replaces the
hard-coded hint with "{n} weeks is your workspace's planning horizon. Change it in Settings →
Industry." Until the profile loads it uses the industry's second preset; once loaded, the
workspace horizon takes over unless the person already picked one.

### 5. Revenue readiness

`sales_readiness(fields, rows)` treats `revenue` as present when `price` and `quantity` are both
mapped; "Revenue by date" then reads available, with label "Revenue by date (price × quantity)".

### 6. One decision count

`GET /decisions`: rows are ordered in SQL by urgency (critical, high, normal, low), then
confidence descending, then newest; `totals` are computed over **all** matching rows; the
response gains `total` (all matching rows) while `count` stays the page length. The Dashboard
headline uses `total` ("25 decisions need you"); the Decisions page shows "Showing 200 of N"
when `total > count`.

### 7. One stock-attention rule

The server gets `location_attention(loc)` mirroring the page's rule (unknown when no cover
figure or no status; healthy when weekly demand is 0 and status healthy; else the status).
The attention filter uses it, considers only locations inside the location filter, and the
response gains `attention_counts: {needs, excess, unknown}` for the current search and
location. The segmented control reads "Needs stock (7)", "Overstock (2)", "Missing data (3)".

### 8. Dashboard empty-forecast copy

When history exists and no forecast does: title "No forecast yet", reason "Your sales history
is in. The first forecast starts on its own — open Forecasts to watch it or start it now."
Without history it keeps "Upload sales history to begin."

### 9. Outdated forecast failures

`read_latest` adds `refresh_outdated: bool` — true when the latest job failed and the forecast
inputs changed after that job started (`forecast_refreshes.input_revision` differs from
`forecast_input_changes.changed_at`). `usePersistedForecast` hides an outdated failure and
starts one automatic attempt per input revision; a failure on the current inputs still shows.

## Error handling

- `PUT /planning/config` out-of-range → 422 with field errors shown under each input.
- Settings save failure → inline error on the card; values stay as typed.
- Forecasts page with the profile unavailable → the presets show, the hint reads "Planning
  horizon unavailable — showing industry presets.", and no horizon is invented.

## Security and tenancy

Everything stays inside tenant-scoped sessions (RLS). `PUT /planning/config` stays owner/admin.
No new tables.

## Testing

Backend (pytest): planning GET defaults/saved/legacy shape; PUT writes the profile horizon and
the flat rules; `load_policy` precedence; `sales_readiness` derived revenue; decisions `total`,
SQL urgency order and all-rows totals; attention rule, location scoping and counts;
`refresh_outdated`. Frontend (Vitest): form validation and percent conversion; Step 3 shows 26
for a fashion workspace with nothing saved; Settings Planning card saves; Focus Profile has no
horizon input; Forecasts starts at the workspace horizon; Dashboard headline uses `total` and
the history-aware copy; Inventory filter counts; outdated failures retried once. Live QA on
`sanket_fashion_qa`.

## Out of scope

Fiscal calendars, monthly planning periods and Sunday weeks (C-D1); per-SKU service levels;
industry examples in Focus Profile copy (D).
