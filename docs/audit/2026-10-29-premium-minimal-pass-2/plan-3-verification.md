# Plan 3 verification — Catalog/stock and Decisions groups

Branch `design/premium-minimal-pass-2`, commits `af4d035..a35bfaa` (2026-10-30).
Plan: `docs/superpowers/plans/2026-10-29-premium-minimal-pass-2-plan-3-catalog-decisions.md`.

## Static checks and unit tests

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run` | 102 files / 481 tests passed (Plan 2 end: 96 / 452) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run build` | passes; main chunk `index-*.js` 856.42 kB (gzip 222.10 kB) vs 856.26 kB (gzip 222.05 kB) at Plan 2 — +0.16 kB |

Test changes that follow a role change, not a weaker assertion:
Inventory attention pills and the dark-mode foreground test moved from
`button` + active class to `radio` + `aria-checked` (and `btn-primary` for the
filled Import button); the "Stock in scope" text assertion was split into the
tile's value (`260`) and hint (`Across 520 stock positions`);
`CompanyTrends.test.tsx` clicks the "Regional insights" radio;
`src/styles/trend-control-tokens.test.ts` now reads the active-option classes
from the kit `SegmentedControl` (which renders the trend view switch) and
checks they compile to `--surface-rgb` / `--text-rgb`.

## Honesty sweep (touched pages)

No raw hex, `rgba(`, violet/purple/indigo, decorative `animate-*`, `stagger-*`,
`tactile-press`, `card-hover-premium`, `glass`, `KPICard` or `PageLoader` in the
ten pages. `?? 0` survivors, all comparisons or counters, none displayed:

- `Inventory.tsx` — `(data?.total_skus ?? 0)` in the pagination guards.
- `Products.tsx` — `(map[id] ?? 0) + 1` while counting SKUs; `skuCountMap[id] ?? 0` only after the SKU list has loaded (a product absent from a loaded list has zero SKUs; an unloaded list renders "—").
- `ShortageAlerts.tsx` — `(alerts.data?.length ?? 0) === 0` deciding whether the decision fallback applies.

## Harness captures (this directory)

`<screen>-<width>-<theme>.png` for Inventory, Products, Skus, ProductDetail,
SkuDetail, Decisions, ShortageAlerts, FinancialImpact, ROIDashboard and
TrendAnalysis at 390, 768, 1280 and 1672 px, light and dark, with
`fixture=planning` (80 files; synthetic, labelled "Synthetic design review").
`<screen>-390-light-unavailable.png` and `<screen>-1280-dark-unavailable.png`
show the every-request-503 path (20 files).

Every one of the 160 renders (80 fixture, 80 unavailable) was asserted:

| Assertion | Result |
|---|---|
| visible `h1` | 160/160 |
| `scrollWidth <= innerWidth` | 160/160 |
| dark class actually applied on dark renders | 80/80 |
| unavailable path shows the named retry (`Retry stock`, `Retry catalogue`, `Retry SKUs`, `Retry product`, `Retry SKU`, `Retry decisions`, `Retry alerts`, `Retry exposure`, `Retry ledger`, `Try again`) | 80/80 |
| unavailable path: no `.t-kpi` tile reads `0` | 80/80 |
| page errors | 0 |

**Defect found here and fixed (`92b5021`):** with every source failing,
Products, SKUs, ProductDetail and SkuDetail returned a bare error box with no
page heading (the harness timed out waiting for an `h1`). Each now keeps its
heading (detail pages: "Product details" / "SKU details" with the back link)
above loading and error states; unit tests assert it.

## Interaction checks (fixture on, 1280 px light unless noted)

| Check | Result |
|---|---|
| Inventory: expand REVIEW-001 | pass — store cards "Hyderabad", "Warangal" render in the expansion row |
| Inventory: select all on page, then deselect | pass — "5 SKU positions selected" appears, then clears |
| Inventory: Location filter | pass — "Clear filters (1)" appears |
| Products list: header sort | pass — `aria-sort="ascending"` after one click |
| Products list: tick a row checkbox | pass — stays on the page, "1 of 2 product selected"; Tab from the checkbox moves focus to the next row (checked in the browser pane; the scripted check misreported `BODY`) |
| Skus list: row checkbox outside the open control | pass; "Average margin" tile reads 54.8% "Across 4 of 5 SKUs with a price and cost" |
| SkuDetail: tooltip order | pass in the browser pane — "Actual —", "Expected 181 units / week", "80% model interval 103–301 units / week" (the scripted hover missed because the chart was below the fold) |
| SkuDetail: horizon radios | pass — ArrowLeft moves "12w · recommended" → "8w" |
| ShortageAlerts: Resolve readable in light mode | pass — white text on `rgb(6, 72, 75)` (was white on near-white `bg-surface-2`) |
| FinancialImpact at 390 px | pass — both tables render as card lists, no `<table>` |

Observed, not changed: at 390 px the Decisions filter bar scrolls
horizontally inside its own bounds, so the Sort select is partly off-screen
until scrolled (the FilterBar's mobile behaviour in spec §2). The harness mounts
every screen at `/workspace`, so the sidebar highlights Dashboard.

## Playwright

`premium-minimal.spec.ts` and `workspace-review-remediation.spec.ts`, run with
`E2E_BASE_URL=http://localhost:5175 E2E_SKIP_WEBSERVER=1` (`:5173` was held by a
separate Vite server for this checkout): first run 100 passed, 2 failed, 11
skipped. Both failures were the Dashboard reference composition at 1672/1680 px:
Task 2 had made `/decisions` return two decisions for every harness screen, and
the Dashboard's pinned composition expects an empty queue. The fixture now
serves the populated queue only to Decisions and ShortageAlerts (`a35bfaa`);
the composition test then passed at all 5 widths. The spec run overwrote 68
tracked PNGs in older `docs/audit/*` directories; those were restored. Eight
older-directory PNGs that were already modified before this session were left
as they were.

## Flagged, not changed

SkuDetail calls `forecastsApi.generate({ horizon })` on mount and on every
horizon change, then keeps only this SKU's rows. `/forecasts/generate`
forecasts the workspace, so each SKU page view can start a full run. Reading
the latest persisted run would avoid that, but changes product behaviour; left
for a product decision.

## Not verified

Real CSV/Excel import of products, SKUs and stock against a live backend;
Export CSV downloads; delete-all and delete-selected mutations against real
data; supplier-draft and AI explanation calls; the `forecastsApi.generate` call
against a running ML service. All screens were exercised with the synthetic
fixture or the all-unavailable path only, not with a real workspace.
