# Fashion scenario levers on Hybrid forecasting (sub-project E)

**Date:** 2026-11-29
**Status:** design delegated to Claude on 2026-11-29; the user's go-ahead on the C–F decisions is
recorded when they hand over `docs/superpowers/HANDOFF-hydrogen.md`
**Branch:** `feat/fashion-client-journey`

## What the code does today (confirmed 2026-11-29)

1. **Signals are the only lever.** The Hybrid page (`frontend/src/pages/HybridForecasts.tsx`)
   runs the baseline plus trend-signal adjustments and shows low/base/high scenarios. A fashion
   planner cannot add what they know: a festive-season lift, a markdown, a promotion week.
2. **No way to scope a run to a style or category.** `HybridForecastRequest` takes raw `sku_ids`
   (≤ 200); the page never sends any, so every run covers the whole catalogue.
3. **A third hard-coded horizon.** The page starts at 12 weeks (`useState(12)`), while the
   workspace horizon (C) is 26 for fashion; the API only fills the horizon when it is omitted.
4. **"Refresh market interest" goes quiet.** On Trend Analysis, the button shows "Market refresh
   queued…", polls for 60 s, then stops with no word on whether anything changed. Viewers get a
   403 that reads as a generic failure.
5. The page already badges results "Scenario · not validated" and disables shortage alerts; that
   honesty stays.

## Goal

A fashion planner can scope a scenario to a category or style, add their own labelled
assumptions on top of the signal scenario and see the effect at once, and always knows which
numbers are SANKET's and which are theirs. Refreshing market interest says what happened.

## Decisions (made for the user under delegation)

- **E-D1 — Assumptions are the planner's, applied in the browser, instantly.** Three levers:
  *Seasonal lift* (+/−% for weeks A–B), *Markdown* (% off from week W; units rise by
  1.2 × the markdown, the same −1.2 price elasticity the scenario simulator assumes) and
  *Promotion week* (+% in one week). They multiply the base scenario's weekly units. They are
  saved on this device per workspace, never sent to the server, never feed decisions.
- **E-D2 — Every assumed number is labelled.** The card is titled "Your assumptions", carries
  the badge "Your assumption · not validated", and the total reads "With your assumptions".
  Units only: "Markdowns lower the price per unit; revenue is not shown here."
- **E-D3 — Scope is resolved by the server** from a category or styles (products), up to 200
  active SKUs; the run stores a readable scope label shown in the result.
- **E-D4 — The Hybrid page starts at the workspace horizon** (`effective_horizon`).
- **E-D5 — Market refresh reports an outcome** by watching the saved evidence's `as_of`.

## Design

### 1. Scope

- `GET /forecast/hybrid/scopes` → `{categories: [{name, sku_count}], styles: [{id, name,
  category, sku_count}]}` for active SKUs of the workspace's industry (styles capped at 500,
  categories sorted by name, "Uncategorised" for none).
- `HybridForecastRequest` gains `category: str | None`, `product_ids: list[UUID]` (≤ 50) and a
  server-set `scope_label`. The router resolves category/styles to `sku_ids`; none → 422 "No
  active SKUs in this group."; more than 200 → 422 "This group has {n} SKUs; scenarios run up to
  200 at a time. Pick a smaller group." Labels: "All products"; "{category} · {n} SKUs";
  "{k} styles · {n} SKUs"; "{category} · {k} styles · {n} SKUs".
- `GET /forecast/hybrid/runs/latest` adds `scope` (from `request_params.scope_label`, default
  "All products"). The hero meta line shows it.
- Page: in "Scenario setup", a Category select (All categories + each with its SKU count) and a
  Style select (All styles in the category + each style), sent with Run scenario.

### 2. Your assumptions

- `utils/scenarioAssumptions.ts`: `Assumptions`, `NO_ASSUMPTIONS`, `weekFactor`,
  `applyAssumptions(path, a) -> {adjusted, total, changePct, active}`; factors multiply; a week's
  factor never goes below 0. Input limits: seasonal −90…200 %, markdown 0…70 %, promotion
  0…300 %, weeks 1…horizon.
- `AssumptionsPanel` (new) under step 2: the three levers with plain labels and hints
  ("e.g. Diwali or wedding season" for fashion), a summary "With your assumptions: {total} units
  ({±x %} vs the base scenario)", a small table of the weeks the assumptions change (week, base,
  with assumptions), and a Reset button. Saved under `sanket.hybrid.assumptions.{industry}`.
- When no lever is set, the panel shows "No assumptions yet. Add what you know about the season,
  markdowns or promotions."

### 3. Horizon

The page reads `industryApi.profile().effective_horizon` for its initial horizon (until the
person edits the field) and keeps sending `horizon_weeks`.

### 4. Market interest feedback

- Viewers and analysts: the button is disabled with "Owners and admins can refresh market
  interest."
- On a queued/running refresh, remember the evidence `as_of` and poll up to 2 minutes. If it
  changes: "Market interest updated {date and time}." If not: "No new market data arrived. The
  market data service may be busy or not running; your saved evidence is unchanged."
- Always show "Last updated {date}" (or "Not refreshed yet") beside the button.

## Error handling

Scope load failure → the selects show "Couldn't load categories" and Run scenario still runs for
all products. 422 scope errors are shown under the selects. Invalid lever input shows the range
under the field and is not applied.

## Security and tenancy

Scope queries are tenant-scoped (RLS + explicit tenant filters); product ids from another
workspace simply match nothing. Assumptions never leave the browser.

## Testing

Backend: scopes endpoint shape; scope resolution (category, styles, both, empty → 422,
> 200 → 422), stored `scope_label`, latest `scope`. Frontend: `applyAssumptions` arithmetic and
limits; panel labels, totals, reset and persistence; scope selects send the right body; initial
horizon from the profile; market refresh outcomes and viewer state. Live QA.

## Out of scope

Saving assumptions on the server or sharing them; feeding assumptions into decisions or the Buying
Sheet; revenue projections.
