# Replenishment Matrix — design

**Status:** design approved in chat, awaiting written-spec review
**Date:** 2026-10-30
**Extends:** `2026-10-30-daily-buying-sheet-design.md`
**Deadline:** client demo, Monday 2026-11-02

## 1. Problem

The client's staff retype numbers into Excel for procurement, and popular sizes
run out unexpectedly ("broken sizes"). They want a numbers-first table for a
40–45 day horizon, a way to stop being alerted about articles already in
production, and a file procurement can use with no retyping.

The Buying Sheet already provides the Winning and Moderate tiers, the colour ×
size grid, four measures per colour, an Excel download and a daily email. This
work extends it. There is no second page.

This spec replaces two decisions in the Buying Sheet spec: "no new tables" and
"a production planning screen is out of scope".

## 2. Scope

**In:** four tabs, a dense single table, horizon selector, a new Net to Produce
calculation, Broken Size flags, production locks, flat procurement export
(.xlsx and .csv), daily email using that export, page styling, a seeded sample
workspace.

**Out:** obtaining the client's dated item-level sales, purchase-order
documents, supplier management, branch views, new forecasting models, automatic
lock release, WhatsApp alert changes.

## 3. Definitions

Existing Buying Sheet definitions stay unless replaced here.

| Item | Definition |
|---|---|
| Horizon | 30, 40 or 45 days. Default 45. Any other value is a 422 |
| Sold / month | Unchanged: units sold in the 30 days ending now |
| Current stock | Unchanged: on hand minus reserved, floored at 0 per location, summed |
| Forecast (horizon) | Weekly P50 from the first current-or-future week, summed by day: each week contributes `p50 × days_used / 7`, so 45 days is 6 full weeks plus 3/7 of the seventh |
| Short forecast | If a SKU's forecast covers fewer days than the horizon, Forecast and Net are `null` with status `short_forecast`. A shorter sum would understate the order |
| Net to Produce | `max(0, forecast − in_stock − on_order)` per size, rounded up to a whole unit. `null` when any input is unknown or stale |
| Broken: red | `in_stock == 0` and `sold > 0` |
| Broken: amber | `in_stock > 0` and `in_stock < sold / 30 × 7` (under 7 days of cover) |
| On order and broken | Units on order do not clear a Broken flag; the shelf is still empty |
| Slow-Moving | Active styles below the Moderate cut-off, plus styles with no sales in 90 days and stock above 0 |

`BROKEN_COVER_DAYS = 7` and `HORIZONS = (30, 40, 45)` are constants in
`buying_sheet.py`, not settings.

`on_order` is `null` only when no stock record exists. Suppliers that do not
report inbound stock read as 0, which the export's Notes sheet states.

**Replaced:** `to_order` no longer comes from `purchase_order` decisions. Staff
must be able to reproduce it from the rows above it. `build_decisions` still
supplies `valid_until` (which SKUs were evaluated), Push and Check first.

## 4. Tabs

| Tab | Contents | Grain |
|---|---|---|
| Winning (default) | Unlocked colours of ranks 1 to `winning_count` | Style then colour |
| Moderate | Unlocked colours of the next `moderate_count` ranks | Style then colour |
| In Production | Every active lock | Style then colour, with lock details |
| Slow-Moving | See section 3. Sold and stock rows only: no forecast or Net | Style then colour |

Locked articles still hold their rank. Unlocking never reshuffles other
articles' tiers, and a lock does not pull a new article into Winning. A style
whose colours are all locked disappears from its tier tab. Totals are computed
from the colours shown.

The selected tab stays in the URL, as today.

## 5. Production locks

### Table: `production_locks`

| Column | Notes |
|---|---|
| `id` | UUID primary key |
| `tenant_id`, `industry` | As other tenant tables |
| `product_id` | FK to `products` |
| `colour` | Display form used on the sheet, including `Not specified` |
| `quantities` | JSONB `{size: units}`: Net to Produce at lock time |
| `skipped_sizes` | JSONB list of sizes whose Net was unknown at lock time |
| `horizon_days` | Horizon the quantities were calculated for |
| `expected_on` | Date, required, not before today |
| `locked_by`, `locked_at` | User and timestamp |
| `released_by`, `released_at`, `release_reason` | Null while active; reason is `unlocked` or `received` |

- Migration `0042`, with RLS enabled and forced, one isolation policy, and grants
  to `sanket_app`, matching `0036_retail_v2_foundation.py`.
- Partial unique index on `(tenant_id, industry, product_id, colour)` where
  `released_at IS NULL`.
- Rows are never deleted, so release history is retained.

### API

| Route | Behaviour |
|---|---|
| `GET /buying-sheet?horizon=45` | Sheet, now with `in_production` and `slow_moving` |
| `POST /buying-sheet/locks` | Body: `{items: [{product_id, colour}], expected_on, horizon}`. All or nothing. The server computes the quantities; the client never supplies them |
| `POST /buying-sheet/locks/{id}/release` | Body: `{reason: "unlocked" \| "received"}`. A second release is a 409 |
| `GET /export/buying-sheet.xlsx?horizon=45` | Flat procurement file |
| `GET /export/buying-sheet.csv?horizon=45` | Same rows, one sheet |

Lock and release require role owner, admin or analyst. Locking an item that is
already locked is a 409 naming the item, and nothing in that request is applied.

### Behaviour

- Lock requires an expected date. The bulk action applies one date to the
  selection.
- Active locks past `expected_on` show an **Overdue** badge. They stay locked.
- **Mark Received does not add stock.** Stock changes only through imports and
  sync. If it is pressed before the stock import, the article can reappear at
  its old quantity. The confirmation text tells staff to import stock first.

## 6. Page

- Header: "Buying sheet", primary **Export Daily Procurement Sheet (.xlsx)** at
  top right, CSV as a secondary action, then the horizon selector.
- One table per tab with a sticky header and a sticky first column, replacing
  the per-style cards. Each style is a header row with `SKU | Article`; each
  colour has a checkbox, a lock action and four rows.
- Size columns: XS, S, M, L, XL, XXL always, then larger sizes only when a style
  on that tab has them, then Total. A size a colour does not have is empty.
- Net to Produce is bold. In a Broken cell, the stock number gets a red or amber
  badge, and a "Broken sizes only" filter joins the search.
- The SKU shown is `style_code`, or the first SKU code when that is null.
- Selecting rows shows a bulk bar: count, expected date, **Lock for Production**.
- In Production shows locked time, locked by, expected date, Overdue, the locked
  quantities, Unlock and Mark Received.
- Changing the horizon refetches. Keep the previous data visible while loading.
- Unknown values show their reason as they do today, never 0.
- A sample workspace shows a "Sample data" banner on this page (section 9).

### Styling

Light values on this page follow the brief: `#FFFFFF` / `#F8FAFC` backgrounds,
`#E2E8F0` borders, `#22C55E` for fills and active tab indicators. Text on
`#22C55E` is dark, because white on it fails contrast. Red and amber are used
only for Broken flags. Colours are scoped tokens on the page root. In dark mode
the page keeps the app's existing tokens, so it does not flash white. Icons come
from `components/ui/icons.tsx` only.

## 7. Procurement export

Sheet **Procurement**, one flat table:

`SKU | Article Name | Color | <sizes> | Total Qty to Produce`

- Rows: unlocked Winning and Moderate colours with total Net above 0, Winning
  first, then by rank.
- Size columns are the union of sizes with a Net above 0, in canonical order, so
  XS or 3XL units are never dropped.
- Empty cells for 0. Numbers are real numbers, not text. Header row frozen, bold
  and filtered.

Sheet **Notes** (xlsx only): generated time, forecast date, horizon, the
formula, how on-order is treated, and every colour left out because a value was
unknown, with the reason. A skipped item must never look like "nothing to buy".

All strings pass through `_spreadsheet_cell`. There is no row cap: a file that
does not fit fails rather than truncates. File name:
`sanket_procurement_<industry>_<YYYY-MM-DD>_<horizon>d.xlsx`.

The daily email attaches this file at 45 days, so locks take effect on the next
send. Its not-ready behaviour is unchanged. `render_xlsx`'s old four-row layout
is removed.

## 8. Architecture

```
load_sheet(horizon) ──► SkuInput(weekly forecast, stock, on_order)
production_locks ─────► SheetInputs.locks
                              │
                     build_sheet(inputs, horizon)   pure
                              │
              BuyingSheet (winning, moderate, in_production, slow_moving)
                ┌─────────────┼──────────────┐
             JSON API   render_procurement   daily email
```

- `buying_sheet.py`: stays pure. Gains `HORIZONS`, `forecast_for_days`,
  `net_to_produce`, `broken_state`, and tab assignment.
- `buying_sheet_loader.py`: passes weekly P50 rather than a 4-week sum, loads
  active locks, loads Slow-Moving stock.
- `buying_sheet_locks.py` (new): create and release, inside the caller's
  RLS session. Application code never uses a superuser connection.
- `models/production_lock.py` (new).
- `buying_sheet_xlsx.py`: `render_procurement_xlsx` and `render_procurement_csv`.
- Frontend: `api/buyingSheet.ts`, `pages/BuyingSheet.tsx`, and
  `components/buying/` split into `MatrixTable`, `LockDialog`, `HorizonToggle`
  and `InProductionTable`; `StyleGrid.tsx` is deleted.

## 9. Sample workspace

`backend/app/scripts/seed_sample_workspace.py`:

- Creates or refreshes only the tenant with slug `sample-ethnicwear`, and refuses
  any other slug. It sets `settings.sample_data = true`.
- Fashion industry, INR, about 48 fictional articles: 30 Winning, 12 Moderate,
  6 Slow-Moving, with `winning_count` 30 and `moderate_count` 12 on that tenant.
- 20 weeks of sales dated relative to now, stock dated now.
- **Ruhani Muslin Thread Embroidery Kurti**, `SKU-1042`, Black and White, S to
  XXL. Black M has 0 in stock against strong sales: a red Broken Size with a Net
  to Produce recommendation.
- Forecasts come from the real pipeline. The script triggers a run and fails
  loudly if it does not complete. It writes no forecast rows itself.
- `sample_data` is exposed to the page, which shows a "Sample data" banner for
  that tenant only. No real tenant is affected and there is no fallback path.

The script needs the ML service up. The forecast must be under 14 days old and
stock under 30 days old, so run it on Sunday night or Monday morning.

## 10. Honest states

Everything in section 5 of the Buying Sheet spec stands. Additions:

| Situation | Result |
|---|---|
| Forecast shorter than the horizon | "Forecast too short" in Forecast and Net; listed in Notes |
| Unknown stock or forecast | Net is null, not 0, and the row is listed in Notes |
| Colour has only unknown Net values | Stays on screen, leaves the Procurement sheet, listed in Notes |
| Lock quantities when Net is unknown | Those sizes are omitted from `quantities`, and the In Production row says so |
| Horizon not 30, 40 or 45 | 422 |

## 11. Testing

TDD throughout. Backend tests need Docker.

**Pure:** day-weighted horizon sum at 30, 40 and 45; short forecast; Net floor,
round-up and on-order; unknown inputs; red and amber boundaries, including 0
sold; tab assignment; locks keep rank; partly locked style; Slow-Moving rules.

**Locks (Postgres):** RLS: tenant A cannot see or release tenant B's lock;
partial unique index; all-or-nothing bulk; double release 409; server-computed
quantities; role check; `expected_on` in the past rejected.

**Export:** flat structure; locked items excluded; size union; numeric cells;
Notes lists skipped items; formula injection stays literal; more than 10,000
rows not truncated; CSV matches xlsx.

**Daily send:** a locked item is absent from the next attachment.

**Frontend (Vitest):** four tabs, horizon refetch, Broken badges and filter,
single and bulk lock, release, Overdue, export buttons, sample banner shown only
when flagged, unknown cells.

**Sample seed:** refuses other slugs; re-run is idempotent; nothing written to
other tenants.

**Performance:** the existing benchmark's 3-second p95 applies to each horizon
change.

**End to end:** on the sample workspace, in the Browser pane: find Ruhani Black
M, lock it, confirm it moves to In Production, export, confirm it is absent, and
reconcile one row by hand.

## 12. Known issues

- Forecast horizon depends on the run. Zero-shot and trained runs that stop
  short of 45 days show "Forecast too short" rather than an understated number.
- Net rounds up per size, so a colour's Total, which is the sum of the displayed
  cells, can run a few units above the unrounded forecast gap.
- `POST /buying-sheet/send/test` catches every `ValueError` as a 403, so a render
  failure is reported as a permissions problem instead of a 503. Its existing
  test fails today. Fix this first: the send path is rebuilt in this work.
