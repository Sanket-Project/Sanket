# Daily Buying Sheet — design

**Status:** design complete, awaiting spec review
**Date:** 2026-10-30
**Origin:** client call with an apparel retailer (500 articles, heading to 1,000)

## 1. Problem

The client cannot act on per-SKU charts and cards across hundreds of articles.
Their staff retype what the app says into Excel, then pass that file to
procurement, who pass it to production. They want one table, by style, colour
and size, for winning and moderate articles, delivered as a file every day.
Slow-moving articles stay out: the client handles those separately.

SANKET already calculates the numbers. It does not put them together, group
styles, or produce a file procurement can use.

## 2. Scope

- **Phase 1 — the sheet:** variant data, ranking, on-screen grid, Excel download.
- **Phase 2 — daily send:** a scheduled email with the Excel file attached.
- **Out of scope:** obtaining dated, item-level sales from the real client. That
  is a data task with the client and is required before the sheet can show their
  real numbers. Also out of scope: branch views, new forecasting models, purchase
  order documents, a production planning screen, and any change to the decision
  engine's arithmetic.

## 3. Product decisions

| Decision | Choice |
|---|---|
| Grid | Four rows per colour: Sold / month, Forecast / month, In stock, To order |
| Columns | One per size, then Total |
| Grouping | Top 35 styles are Winning, next 100 are Moderate; both are workspace settings |
| Below moderate | Not on the sheet |
| Moderate tab | Same grid as Winning, plus a **Push** label |
| Location | Whole company only |
| Build | Calculated on request, no new tables |

The moderate count of 100 is a placeholder until the client confirms it. "Pitch"
in the client call is read as "push these to sell"; the grid-plus-label choice
stays correct if that reading is wrong.

## 4. Definitions

All figures cover every location and the active industry only.

| Item | Definition |
|---|---|
| Style | `Product`. Each colour and size is a `Sku` |
| Colour | `Sku.attributes["color"]`, trimmed, title-cased for display |
| Size | `Sku.attributes["size"]` through `normalize_size`, ordered by `size_rank` (`app/services/fashion_sizes.py`) |
| Sold / month | Sum of `units_sold` over the 30 days ending now |
| Forecast / month | Sum of weekly P50 for the first 4 current-or-future weeks from `future_forecast_bands` |
| In stock | Sum of `on_hand_units − reserved_units`, floored at 0 per location row |
| To order | Sum of `recommended_units` over `purchase_order` decisions from `build_decisions`; 0 when the SKU was evaluated and none exists |
| On order | Sum of `inbound_units`; shown as a note on a cell, not a row |
| Rank score | `units_sold` in the last 90 days ÷ `max(4, weeks since first sale in that window)` |
| Rank order | Score descending, then units, then style name, so the order is stable. Styles with no sales in 90 days are not ranked and stay off the sheet |
| Push | A moderate style with an `excess_stock` decision on any of its SKUs |
| Check first | A style where any order came with confidence below `min_confidence_to_act` |

Total on the Sold, Forecast, In stock and To order rows is the sum of known
values only. If any size on that row is unknown, the total is shown with a
"partial" marker. It is never presented as complete.

## 5. Honest states

A size cell is never shown as 0 when the truth is "unknown".

| Situation | Cell shows | Why |
|---|---|---|
| Stock missing or older than `STALE_STOCK_DAYS` | To order: "Stock out of date" | The engine skips these SKUs; 0 would read as "don't buy" |
| SKU not in the current forecast | Forecast and To order: "No forecast" | Same |
| Colour and size combination does not exist | Empty cell | No such SKU |
| SKU with no size or colour | Row or column "Not specified" | Its units must still count |

When both problems apply, `no_forecast` wins. In stock still shows its last known
value when stock is stale, and is `null` only when no stock record exists. Sold /
month is always known, because no sales rows means 0 sold.

Sheet-level states:

| Situation | Behaviour |
|---|---|
| No completed forecast, or one older than `FORECAST_MAX_AGE_DAYS` | No grid; show the `BuildResult.reason` and a link to Forecasts |
| Forecast covers fewer SKUs than ranked styles contain | Banner: "Forecast covers X of Y SKUs on this sheet" |
| Fewer than 12 active SKUs have sales in 90 days | Empty state asking for item-level sales |
| Over 80% of active SKUs sit under one product whose `category` is `Imported` | Empty state explaining styles are not set up, linked to Integrations |
| Over 20% of sheet SKUs lack size or colour | Banner naming the count |

The 12 and 80% thresholds are constants in the service, not settings.

## 6. Architecture

```
historical_sales ─┐
forecast_results ─┤
inventory_levels ─┼─► load_inputs() ─► SheetInputs ─► build_sheet() ─► BuyingSheet
skus / products  ─┤      (async, RLS session)          (pure)             │
build_decisions ──┘                                              ┌────────┼─────────┐
                                                                 ▼        ▼         ▼
                                                             JSON API   render_xlsx  Phase 2 email
```

### Units

- **`backend/app/services/buying_sheet.py`**
  - Frozen dataclasses: `SheetInputs`, `SizeCell`, `ColourBlock`, `StyleBlock`,
    `BuyingSheet`.
  - `build_sheet(inputs, *, winning_count, moderate_count, now) -> BuyingSheet`:
    pure, no SQLAlchemy or FastAPI, in the style of `decision_engine.py`.
  - `load_settings(tenant_settings) -> (winning_count, moderate_count)`, reading
    `Tenant.settings["buying_sheet"]`, defaults 35 and 100, invalid values fall
    back with a warning like `load_policy`.
- **`backend/app/services/buying_sheet_loader.py`**
  - `load_sheet(session, *, tenant_id, industry, policy, now) -> BuyingSheet`.
  - Aggregates with SQL `GROUP BY`; no per-SKU query loops.
  - Calls `build_decisions` and does not persist its result.
- **`backend/app/services/buying_sheet_xlsx.py`**
  - `render_xlsx(sheet) -> bytes`, run through `asyncio.to_thread` by callers.
- **`backend/app/routers/buying_sheet.py`**
  - `GET /buying-sheet` and `PUT /buying-sheet/settings` (`require_admin`).
  - Registered in `main.py` alongside the other routers with the same `gated`
    dependencies.
- **`backend/app/routers/export.py`**
  - `GET /export/buying-sheet.xlsx`.
- **`backend/app/scripts/backfill_variant_attributes.py`**
  - Reads `… - Colour / Size` from `Sku.description`. Dry run by default;
    `--apply` writes. Never overwrites an existing value. Reports parsed, skipped
    and unparseable counts. Requires `--tenant-slug`.
- **`frontend/src/pages/BuyingSheet.tsx`**, **`frontend/src/api/buyingSheet.ts`**,
  **`frontend/src/components/buying/StyleGrid.tsx`**.
  - Route `/workspace/buying-sheet`, Sidebar entry directly above Decisions,
    `exportApi.buyingSheetXlsx`.

### API shape

```jsonc
{
  "generated_at": "2026-10-30T09:15:00Z",
  "forecast_run_id": "…", "forecast_completed_at": "…",
  "state": "ready",            // ready | no_forecast | no_sales | no_styles
  "reason": null,
  "coverage": { "sheet_skus": 410, "forecast_skus": 402, "stock_skipped": 3,
                "missing_variant": 0 },
  "settings": { "winning_count": 35, "moderate_count": 100 },
  "winning": [StyleBlock], "moderate": [StyleBlock]
}
```

```jsonc
// StyleBlock
{
  "product_id": "…", "name": "Rohani Kurti", "category": "Ethnic Wear",
  "style_code": "SWF-KRT-017", "rank": 1, "score": 41.5,
  "push": false, "check_first": false,
  "sizes": ["S", "M", "L", "XL"],
  "colours": [{
    "colour": "Black",
    "cells": { "M": { "sku_id": "…", "sku_code": "…",
                      "sold": 30, "forecast": 34, "in_stock": 12,
                      "to_order": 28, "on_order": 0,
                      "status": "ok" } },   // ok | stock_stale | no_forecast
    "totals": { "sold": 80, "forecast": 90, "in_stock": 78, "to_order": 37,
                "partial": false }
  }],
  "totals": { "sold": 310, "forecast": 345, "in_stock": 290, "to_order": 120,
              "partial": false }
}
```

Unknown values are `null`, never 0. `style_code` is the longest common prefix of
the style's SKU codes with any trailing separator removed; `null` when empty.

## 7. Page

- Header: "Buying sheet", description "What to buy today, by style, colour and
  size", generated time, forecast date, and a **Download Excel** button.
- Tabs: Winning (35), Moderate (100). The selected tab is stored in the URL.
- Search by style name or code. Filters: "Has orders", "Push" (Moderate only).
- Each style is a card with rank, name, code, Push and Check first labels, then
  the grid. To order is emphasised. Sticky first column on narrow screens.
- All styles render expanded; there is no per-style chart.
- A short key under the header: "To order accounts for stock already on the way."
- Icons come from `frontend/src/components/ui/icons.tsx` only. Follow
  `frontend/DESIGN.md`; teal/mint, not lavender.
- Limit: To order on the sheet does not change when a decision is accepted or
  dismissed. The key says so: "Accepting or dismissing on Decisions does not
  change this sheet."

## 8. Excel file

- File name: `sanket_buying_sheet_<industry>_<YYYY-MM-DD>.xlsx`.
- Sheets: **Winning**, **Moderate**, **Notes**. Notes holds generated time,
  forecast date, definitions, and skipped-SKU reasons.
- One block per style: a title row with rank, name, code and labels; a header row
  of sizes; then four rows per colour; then a style total row.
- Sizes differ by style, so each block has its own header row.
- Text states ("Stock out of date", "No forecast") appear in cells as text.
- Every string passes through `_spreadsheet_cell` (formula injection). Move it to
  a shared location, keeping `export.py` behaviour.
- Freeze the first column. No row cap: a sheet that does not fit must fail, not
  truncate.

## 9. Phase 2: daily send

### Settings

`Tenant.settings["buying_sheet"]["send"]`:

```jsonc
{ "enabled": false, "recipients": ["a@b.com"], "send_hour": 8,
  "timezone": "Asia/Kolkata", "configured_by": "<user uuid>",
  "last_attempt_on": null, "last_sent_on": null, "last_status": null }
```

- `GET` and `PUT /buying-sheet/send` (`require_admin`), at most 5 recipients,
  validated with `address()`. Saving records the admin as `configured_by`.
- Settings UI on the Notifications page.
- `POST /buying-sheet/send/test` with `{ "confirm": true }` sends today's sheet
  to the current admin's own address only, with its own delivery key.

### Job

- `app/workers/buying_sheet_send.py` modelled on `whatsapp_digest.py`: a `tick`
  on the leader loop, enabled by `buying_sheet_send_worker_enabled` (default
  false), using `db.worker_tenant_ids("buying_sheet")`.
- Runs when the local time is at or past the send hour and `last_attempt_on` is
  not today. Before building, it locks the tenant row and writes `last_attempt_on`
  and `last_status: "sending"`, so one day gets exactly one attempt however often
  the tick fires. Without this, each tick would render new bytes and collide with
  the delivery keys of recipients already sent.
- Builds the sheet once, renders once, sends to each recipient through
  `deliver_email` as `configured_by`, with `confirm=True`. One recipient's failure
  does not stop the others; `last_status` records the outcome per recipient.
- Delivery key: `buying-sheet:<YYYY-MM-DD>:<first 16 hex of sha256(recipient)>`.
- If `configured_by` is no longer an active owner or admin, `deliver_email`
  raises; record `last_status`, send nothing, show it in Settings.
- If `state != "ready"`, send a plain email with the reason and no attachment.
  Procurement should not mistake silence for "nothing to buy".
- `last_sent_on` is written only when every recipient reports `sent`. `unavailable`
  never counts as sent.
- No automatic retry. Rendering twice yields different bytes, and `deliver_email`
  refuses a second message under the same key. Failures appear in `last_status`.

### Email changes

- `send_email` and `deliver_email` gain optional `attachment_name` and
  `attachment_mime`, defaulting to today's PDF and `sanket-roi.pdf`, so existing
  callers are unchanged.

## 10. Testing

Follow TDD. Backend tests need Docker (testcontainers).

**`build_sheet` (pure):** rank order and ties; 4-week floor on a new launch;
winning and moderate counts; style below the cut-off excluded; every size present
including 0 orders; `stock_stale` and `no_forecast` are `null`, not 0; partial
totals; size order; "Not specified" bucket; Push on moderate only; Check first;
SKU in two decisions sums; allocation and transfer decisions ignored.

**Loader and API (Postgres):** RLS: tenant A cannot see tenant B; active industry
only; inactive SKUs excluded; each `state`; `PUT` settings rejected for
non-admins; no fabricated values with empty inputs.

**Excel:** block structure, all three sheets, unknown text cells, formula-injection
string kept literal, more than 10,000 rows not truncated.

**Backfill:** dry run writes nothing; existing values kept; unparseable reported.

**Frontend (Vitest):** both tabs, labels, each cell status, filters, Download,
error and empty states, Sidebar order (existing `Sidebar.test.tsx` must stay green).

**Phase 2:** due-hour logic, once per day, `unavailable` leaves no stamp, not-ready
email has no attachment, removed admin sends nothing, default attachment
unchanged for the ROI email, test send goes only to the caller.

**Performance:** benchmark `GET /buying-sheet` on `swecha-demo` in
`backend/benchmarks/`. Target p95 under 3 seconds. If missed, add a 5-minute cache
keyed by tenant, industry, forecast run and latest stock `as_of`, through
`app/core/cache.py`.

**End to end:** run a full forecast on `swecha-demo` first, because its latest
run covers 15 SKUs. Then load the page, download the file, and reconcile one
style by hand against `historical_sales`, `inventory_levels` and Decisions.

## 11. Known issues

- `GET /export/forecast.xlsx` truncates at 10,000 rows without warning. A 1,116-SKU
  12-week run has 13,392 rows. Separate from this work; the new file must not
  repeat it.
- `build_decisions` runs the full engine, including network decisions, on each
  request. The performance test above decides whether a cache is needed.
- `build_decisions` limits SKUs to `forecast_max_skus`. Those beyond it appear as
  "No forecast", not 0.
- The hub importer's single "Imported items" product is why the state `no_styles`
  exists. Fixing that importer is separate work.
