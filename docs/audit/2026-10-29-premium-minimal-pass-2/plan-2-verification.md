# Plan 2 verification — Sales and Forecasts groups

Branch `design/premium-minimal-pass-2`, commits `1f5585b..f8f08e1` (2026-10-29).
Plan: `docs/superpowers/plans/2026-10-29-premium-minimal-pass-2-plan-2-sales-forecasts.md`.

## Static checks and unit tests

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run` | 96 files / 452 tests passed (Plan 1 end: 95 / 431) |
| `npm run lint` | 0 errors, 0 warnings (three fast-refresh warnings introduced mid-plan were fixed in `f8f08e1`) |
| `npm run build` | passes; main chunk `index-*.js` 856.26 kB (gzip 222.05 kB) vs 855.22 kB (gzip 221.71 kB) at `0cfd014` — +1.04 kB |

## Harness captures (this directory)

`<screen>-<width>-<theme>.png` for SalesAnalytics, LiveSales, Forecasts,
HybridForecasts at 390, 768, 1280, 1672 px, light and dark (32 files), all
with every API request answering 503 (the unavailable path). Each capture
asserted a visible `h1` and `scrollWidth <= innerWidth`: 32/32 passed.

## Carry-forward checks

| Item | Result |
|---|---|
| CF1 DESIGN.md KPICard row | Fixed (`1f5585b`). |
| CF2 SalesAnalytics heading when all sources unavailable | Fixed (`2b926db`); seen in browser: heading + "Client reports unavailable" + "Retry reports". The same gap on Forecasts ("Forecast methods could not be loaded" with no heading) was found in the harness and fixed (`51b3620`). |
| CF3 DataTable sticky header under `maxHeight` | `thead` computes `position: sticky` inside the scroll region. Not exercised with enough rows to scroll (synthetic history has 3 buckets). |
| CF3 FilterBar `-m-1 p-1` | At 390 px the Sales filter strip computes `overflow-x: auto` and fits; no page scroll. At 1280 px it wraps (`overflow-x: visible`). |
| CF3 control heights | `Select` md computes 40 px, matching DESIGN.md. |
| CF3 `.t-table` | Sales history table computes `font-size: 13px`. |
| CF6 ForecastChart on ChartTooltip | Done (`3a4feff`); tooltip order actual → expected → 80% model interval is unit-tested. |

## Playwright

`sales-analytics-design.spec.ts` and `premium-minimal.spec.ts`: 108 passed. The
HybridForecasts review test looked up the old empty-state text; the text was
updated (assertion unchanged) and both cases pass. Two Daily-toggle assertions
moved from `button`/`aria-pressed` to `radio`/`aria-checked`.

`forecast.spec.ts` (3 tests), run against the dev stack backend on `:8010`
(`VITE_PROXY_TARGET=http://127.0.0.1:8010`; `:8000` is an unrelated local app):

- "navigate to forecasts page and display the forecast panel": **passed**.
- "trigger a forecast run and render results": **failed on data, not UI**. The
  `sanket-dev` workspace has no sales history, so the service refused the run.
  The page showed its heading, the status "No saved forecast yet", the alert
  "Forecast could not be generated. Cannot zero-shot forecast: no SKU has the 8
  weekly observations…", a "Retry forecast" button and the "No forecast to
  display" state. The spec waits for a chart, a table or `data-testid="forecast-error"`,
  none of which a refused run renders.
- "show forecast for a specific SKU": **skipped** by the spec itself (no
  `select[name*='sku']` on this build).

## Not verified

Live Shopify feed, real WebSocket stage events from a running forecast worker,
Excel/CSV export downloads, and the delete-all-sales mutation against real data.
Populated Forecasts/Hybrid result states were verified only by unit tests, not
by a harness capture with data.
