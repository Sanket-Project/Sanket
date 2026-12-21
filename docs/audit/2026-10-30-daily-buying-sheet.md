# Daily buying sheet — Phase 1 verification

Verified locally on 2026-10-30 on `design/premium-minimal-pass-2`. Scope follows
`docs/superpowers/specs/2026-10-30-daily-buying-sheet-design.md`, Phase 1 only.
The user approved combining SKUs that share a colour and normalized size.

## Delivered

- Pure, frozen buying-sheet data model and ranking builder; SQL-aggregated,
  tenant-scoped loader reusing `build_decisions` without persisting decisions.
- Authenticated GET `/api/v1/buying-sheet`; administrator PUT
  `/api/v1/buying-sheet/settings`, preserving unrelated and send settings.
- GET `/api/v1/export/buying-sheet.xlsx`; Winning, Moderate and Notes sheets,
  shared spreadsheet injection protection, explicit Excel-limit failures.
- `/workspace/buying-sheet`, navigation immediately before Decisions, URL tabs,
  search/order/Push filters, coverage and partial-total explanations, download.
- Tenant-specific, dry-run-default variant backfill and repeatable benchmark.

Duplicate variants retain every SKU ID/code. A combined metric is unknown if
any constituent is unknown. Totals sum known constituent SKU values and identify
which metrics are partial. No purchase arithmetic, model rules or schema changed.

## Verification

| Check | Actual result |
|---|---|
| `frontend: npm run typecheck` | Passed on final rerun |
| `frontend: npm run lint` | Passed |
| `frontend: npm test` | 115 files, 574 tests passed, 272.13 seconds |
| Final affected frontend tests (page, API, Sidebar) | 3 files, 23 tests passed, 5.01 seconds |
| `backend: uv run pytest` | 1,363 passed, 5 warnings, 412.17 seconds |
| Ruff on all new backend implementation and test files | All checks passed |
| Browser: real demo page and Excel download | Passed |
| SQL / API / Decisions / Excel reconciliation | Passed for every cell of selected style |
| Responsive widths 390, 768, 1280, 1536 | Document width equals viewport; table scroll contained |
| Mobile and desktop, light and dark | Visually inspected; original theme and viewport restored |

The first frontend typecheck found an implicit `this` type in a download test;
the test now declares `this: HTMLAnchorElement`. The initial backend run had
1,359 passes and one Hypothesis `FailedHealthCheck` for slow input generation
in the existing allocation test. Its exact seed
`332113347656571828143833806351162442090` passed all nine allocation tests in
0.75 seconds when rerun. A later collection exposed the ML/backend `benchmarks`
package-name collision in the new benchmark test; that test now loads its
intended file explicitly. The final full suite above includes that fix and all
three benchmark tests. Remaining warnings concern Starlette/httpx,
`argon2.__version__`, and existing `datetime.utcnow` calls.

Backend tests cover ranking/ties/new launches, counts/cutoffs, missing variants,
normalized sizes, duplicate aggregation, null precedence, known and partial
totals, PO-only summation, Push/Check first, PostgreSQL RLS/industry/inactive
filtering, readiness states, forecast caps, constant query counts, admin/auth,
Excel injection and more than 10,000 rows, backfill dry/apply behavior, and timing.
Frontend tests cover tabs, labels, filters, unknown/absent cells, download,
error/empty states and navigation placement.

Final diff review checked the implementation against spec sections 5, 9 and 10:
honest states are preserved; no Phase 2 sending/settings/job implementation was
added. Existing unrelated working-tree changes were retained. No staging,
committing, pushing, branch changes or email sending occurred.

## Demo data and forecast limitation

Environment: local backend `127.0.0.1:8010`, frontend `127.0.0.1:5173`, database
`sanket_recovered_20261026`, application role `sanket_app`. Strict RLS check passed.
All direct verification reads used the tenant-scoped application session.

For `swecha-demo`, the backfill dry run reported 1,199 parsed, 0 skipped, 0
unparseable; applying it filled previously missing variant attributes on those
1,199 SKUs. Existing attributes were not overwritten.

A full `/forecasts/generate` request with `{"horizon":12}` and no SKU filter
completed successfully in 27.56 seconds. Run
`4ee3db93-3895-4278-a1dc-ff9bdb919433` produced 180 predictions for 15 series.
The model omitted 1,101 series for `missing_weekly_coverage` and 83 for
`insufficient_history`. No missing history was fabricated to enlarge coverage.
See [forecast summary](2026-10-30-daily-buying-sheet/forecast-summary.json).

The ready sheet contains 35 winning and 100 moderate styles, 1,129 SKUs, 15 with
forecasts, no stock-skipped SKUs and no missing variants. The interface and
workbook make forecast gaps explicit. This is a data limitation of this demo,
not evidence of broad forecast coverage.

## Performance

30 authenticated GET requests: p95 **0.8528473 seconds**, below the 3-second
target. First request was **8.0316836 seconds**. No cache was added because the
specified p95 threshold passed. This measurement covers the actual 1,129-SKU
sheet with only 15 forecast-covered SKUs; it does not establish performance for
a fully forecast-covered catalogue. See [all timings](2026-10-30-daily-buying-sheet/benchmark.json).

Reproduce with `backend/benchmarks/buying_sheet.py --samples 30` and
`BUYING_SHEET_TOKEN`, or `--credentials` pointing to the existing local demo
credentials JSON. Credentials are not included in audit artifacts.

## Reconciled style

Mahika Viscose Smocked Top (`SWF-TOP-008`), rank 5:

| Metric | Source/API/Excel value | Page display |
|---|---|---|
| Sold, last 30 days | 107 | 107 |
| First four forecast weeks | 19.4965, partial | 19.5 (partial) |
| Available stock | 688 | 688 |
| Purchase-order units | 0 known, partial | 0 (partial) |

Sales were independently summed from `historical_sales` over the generated-time
window. Inventory used `SUM(GREATEST(0, on_hand_units - reserved_units))` and
`SUM(inbound_units)`. Forecasts averaged models per SKU/week then summed the
first four current-or-future weeks. Orders were summed only from compute-only
purchase-order decisions. Every size/colour cell matched the API and the
browser-downloaded workbook. Ivory L forecast is 9.5095, stock 100, inbound 0;
Peach L forecast is 9.987, stock 54, inbound 36. Other sizes without forecasts
remain unknown. See [cell-level evidence](2026-10-30-daily-buying-sheet/reconciliation.json).

The downloaded file is
`C:\Users\admin\Downloads\sanket_buying_sheet_fashion_2026-10-30.xlsx`.

## Visual evidence

![Desktop light](2026-10-30-daily-buying-sheet/desktop-light.png)

[Desktop dark](2026-10-30-daily-buying-sheet/desktop-dark.png) ·
[Mobile light](2026-10-30-daily-buying-sheet/mobile-light.png) ·
[Mobile dark](2026-10-30-daily-buying-sheet/mobile-dark.png)

## Phase boundary

Stopped before Phase 2. Daily email delivery, send configuration, scheduler,
test-send endpoint and attachment changes remain unimplemented as requested.
