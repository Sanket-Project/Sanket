# SKU performance board and warehouse views — design

Date: 2026-11-02 · Status: approved in chat, spec awaiting review · Path: architectural

Decisions taken with the user:

- **Good / Mid / Low means sales speed:** units sold per week over the last 90
  days, compared with the company's other SKUs. Top 20% Good, next 50% Mid,
  bottom 30% Low.
- **Cards stay at SKU level**, as the user asked. Three sections, each card with
  a small chart, what to do, and a "Why this advice?" pop-up.
- **Forecast and Hybrid share one board.** Hybrid never changes the advice.
- **Warehouse data appears only when the source data names two or more
  warehouses** (AGENTS.md §6). Single-warehouse companies see today's layout.
- **Build order:** Forecast, Hybrid, Sales, Inventory. The app works after each.

The approved mockups are in the conversation of 2 November 2026. Their numbers
were examples.

## 1. Problem

| Page | What is wrong today | Where |
|---|---|---|
| Forecasts | 6 SKUs per page in SKU-id order, so nothing important comes first | `persisted_forecasts.py:110` |
| Forecasts | Each card embeds the full chart, with legend, notes and weekly table | `Forecasts.tsx:197`, `ForecastChart.tsx` |
| Forecasts | Cards say "review Decisions" rather than what to do | `Forecasts.tsx:134` |
| Forecasts | Cards show no past sales, so a prediction has nothing to compare with | `Forecasts.tsx:197` |
| Forecasts | Search says "Product name or SKU" but checks SKU code and description only | `persisted_forecasts.py:87` |
| Hybrid | Only the first 6 SKUs can ever be seen | `HybridForecasts.tsx:132` |
| Hybrid | The result lives in component state and is lost on reload | `HybridForecasts.tsx:39` |
| Sales | Warehouse totals exist, but not which SKU sold where | `sales_analytics.py:453` |
| Sales | `/branches` groups by trimmed text, so `Delhi` and `delhi` are two rows | `sales_analytics.py:465` |
| Sales | `POST /analytics/sales/ingest` cannot record a warehouse | `sales_analytics.py:608` |
| Inventory | Warehouse numbers are hidden until a row is expanded | `Inventory.tsx:179` |

## 2. Existing pieces this builds on

- `decision_engine` already says what to do: `purchase_order`, `excess_stock`,
  `safety_stock_update`, `allocation`, `transfer`. Every number behind a decision
  is saved in `Recommendation.inputs`.
- `coverage()` gives days of cover per SKU and per location, for a chosen list of
  SKUs.
- `confidence_for()` gives a 0–100 readiness score with plain reasons.
- `weekly_history()` gives dense weekly sales per SKU.
- `location_forecast_results` and `/locations/forecast` split a forecast by
  location.
- `buying_sheet_loader.py` already reads 90-day units per SKU.
- `ForecastChart` stays as the full chart, used inside the pop-up.

## 3. Performance groups

A new pure module, `backend/app/services/sku_performance.py`, ranks SKUs. No
database access, so every rule is unit tested directly.

**Input per active SKU:** `units_90`, all-time `first_sale`, `available_units`,
`created_at`. Units use the same definition as the Buying Sheet loader. The
shared query moves to one function so the two cannot drift. The Buying Sheet's
own ranking does not change.

**Speed:** `units_90 / weeks_active`, where `weeks_active` is the weeks since the
all-time first sale, held between 4 and 90/7 (12.86).

**Grouping, in this order:**

1. **New:** first sale under 28 days ago, or never sold and created under 28 days
   ago. Shown as "Too new to rank", so a new SKU is not marked Low unfairly.
2. **Ranked:** `units_90 > 0`. Sort by speed, highest first. A SKU's position is
   `(rank of the first SKU with the same speed − 1) / count`, so tied SKUs always
   land in the same group. Below 0.20 is Good, below 0.70 is Mid, otherwise Low.
3. **No recent sales, with stock:** always Low, sorted after ranked Low SKUs.
   They do not count towards the percentages, otherwise a catalogue full of dead
   stock would inflate Good.
4. **No recent sales, no stock:** left off the board. A one-line note gives the
   count.

If fewer than 5 SKUs are ranked, the groups mean nothing. The board then shows one
list headed "Not enough SKUs to compare yet".

Rankings are company-wide. Ranking within each warehouse is left for later.

A SKU that is out of stock may look slower than its real demand. The rank stays
as measured, and the pop-up says so when `available_units` is 0.

## 4. Advice on each card

Stored decisions change only on `POST /decisions/refresh`, so "no open decision"
does not prove "nothing to do". Two changes make the card honest:

1. `decision_builder.refresh` records `decisions_refreshed_at` in the run's
   `metrics`.
2. The forecast refresh job calls `decision_builder.refresh` as its last,
   best-effort step. A failure is logged and does not fail the forecast.

Each card gets one advice state:

| State | When | Example wording |
|---|---|---|
| `act` | An open, unexpired decision exists | "Order 140 units this week" |
| `check` | Open `purchase_order` below `min_confidence_to_act` | "Check before ordering" |
| `blocked` | No forecast for this SKU, stock missing or stale, forecast too old, or decisions not yet run for this forecast | "Can't advise yet: stock was last updated 40 days ago" |
| `decided` | The decision for this run was accepted or dismissed | "You accepted this order on 2 Nov" |
| `none` | Decisions ran for this forecast and nothing is open | "No action needed" |

- With several open decisions, the card shows the most urgent. Ties go
  `purchase_order`, `allocation`, `transfer`, `excess_stock`. Others appear as
  "+1 more action" and are listed in the pop-up. `safety_stock_update` appears
  only in the pop-up.
- `no_sales` is a card-only `act` advice for section 3 rule 3: "Clear or stop
  stocking", with "45 units left, none sold in 90 days". It is a stated fact, not
  a `Recommendation`, so it has no accept or dismiss action, and it sorts as `low`
  urgency.
- The note's stock figure comes from `Recommendation.inputs.days_of_cover` when a
  decision exists, because that is the figure the decision used. Otherwise it
  comes from `coverage()`'s company-wide `cover_days`. The pop-up's warehouse rows
  show each warehouse's own cover, so they will not equal the card's figure.
- Wording comes from a pure function, `plain_advice()`, because engine headlines
  carry SKU codes and jargon. The engine's own text is unchanged.
- Sort inside a group: `act` by urgency, then `check`, `blocked`, `decided`,
  `none`, then speed, highest first.

**Summary strip:** Order now (`purchase_order` in `act`), Move between warehouses
(`allocation`, `transfer`), Too much stock (`excess_stock`, `no_sales`), and
Needs checking (`check`, `blocked`). Clicking a tile filters the board. The last
tile's label changed from the mockup's "Can't advise yet" so it also covers
low-confidence orders.

**Advice freshness:** the board shows when advice was last updated. If stock has
changed since then, or decisions have not run for this forecast, a banner offers
"Update advice", which calls the existing `POST /decisions/refresh`.

## 5. Backend API

All routes use the verified tenant and active industry, and RLS-scoped sessions.

**`GET /forecasts/board?source=baseline|hybrid&search=&needs_action=false&filter=`**

Everything the page needs at first load:

```json
{
  "state": "ready | no_forecast | no_hybrid_run | no_sales | few_skus",
  "reason": null,
  "run": { "id": "…", "completed_at": "…", "horizon_weeks": 12, "source": "…" },
  "advice": { "updated_at": "…", "current": true, "blocked_reason": null },
  "summary": { "order": 14, "move": 3, "excess": 22, "needs_check": 5 },
  "groups": {
    "good": { "count": 120, "cards": [] },
    "mid":  { "count": 300, "cards": [] },
    "low":  { "count": 180, "cards": [] },
    "new":  { "count": 9,   "cards": [] }
  },
  "hidden_no_stock_no_sales": 40
}
```

Each group carries its first 6 cards. Search matches SKU code, product name and
description. `filter` is empty or one of `order`, `move`, `excess`, `needs_check`,
matching the summary tiles. When `state` is `few_skus`, every card comes back
under `groups.all` and the other groups are empty.

**`GET /forecasts/board/cards?group=&source=&search=&needs_action=&filter=&offset=&limit=24`**

One page of one group, for "See all".

**Card shape:**

```json
{
  "sku_id": "…", "sku_code": "KRT-BLK-M", "product_name": "Cotton kurta",
  "variant": "black M", "group": "good",
  "speed": { "units_per_week": 28.1, "units_90": 360, "faster_than_pct": 85 },
  "trend_pct": 12,
  "history": [{ "week": "2026-08-10", "units": 12 }],
  "forecast": [{ "week": "2026-11-02", "p10": 20, "p50": 30, "p90": 41 }],
  "cover_days": 13,
  "advice": { "state": "act", "kind": "purchase_order", "text": "…",
              "note": "…", "urgency": "high", "more_actions": 0 }
}
```

`history` is the last 12 weeks, with observed zeros kept. `forecast` is the first
8 weeks of the run, or fewer if the run is shorter, averaged per date as
`read_latest` does. A SKU with no forecast has `forecast: []`. `trend_pct`
compares the last 4 complete weeks with the 4 before, and is null when the
earlier window sums to zero.

**`GET /forecasts/board/skus/{sku_id}/why?source=`**

Loaded only when the pop-up opens:

- `lead`: one plain sentence.
- `speed`: "Sells about 28 a week, faster than 85% of your SKUs."
- `working`: the rows that add up to the number. For `purchase_order`, from
  `Recommendation.inputs`: expected sales over the window, safety buffer, minus
  available, minus on the way, plus any MOQ rounding, ending at the order. The
  rows must add up exactly. Assumed lead times are labelled as assumed.
- `forecast_facts`: recent weekly average, expected weekly average, trend, and
  readiness score with its reasons.
- `warehouses`: name, available, sold per week, days of cover, from `coverage()`.
- `other_actions`, and `flags` such as out of stock or lead time assumed.
- `hybrid`: only for `source=hybrid`, see section 7.

Text is built by deterministic functions in `sku_explanation.py`. No AI model
writes these numbers or sentences.

**`GET /export/forecast-board.xlsx`**

Columns: group, product, SKU, units per week, trend, advice, reason, days of
stock. Uses the existing spreadsheet helpers.

**Performance:** the all-SKU work is the ranking query, open decisions and stock
dates. Coverage, history and forecast rows are read only for SKUs on the page.
Responses use the existing tenant response cache. A benchmark in
`backend/benchmarks/` measures the board at 30,000 SKUs, the `forecast_max_skus`
limit.

## 6. Forecast page

New components in `frontend/src/components/forecast-board/`:

- `ForecastBoard.tsx`: summary strip, search, "Only SKUs that need action", chart
  key, sections and download button.
- `SkuCard.tsx`: name, SKU code, trend, small chart, advice, note, "Why this
  advice?".
- `SkuSparkline.tsx`: inline SVG, 52px high. Past sales solid in
  `--chart-actual`, forecast dashed in `--chart-forecast`, P10–P90 band shaded.
  One key above the sections rather than one per card. Hover shows week and units.
  An `aria-label` gives the summary in words. Zero weeks stay zero, and gaps stay
  gaps.
- `WhyDialog.tsx`: uses `Modal` size `lg`, loads the `why` route on open, and
  shows loading and error states. Disclosures hold the full `ForecastChart` with
  weekly values, and "Forecast by warehouse".
- `LocationForecastView` moves out of `Forecasts.tsx` into its own file, unchanged.

`Forecasts.tsx` keeps the run status, run details, forecast settings, omitted-SKU
table and `ForecastConfidencePanel`. `SkuForecastChart`, the SKU paging and the
"By location" section go away. Each section shows 6 cards. "See all" shows one
group, 24 per page, using `?group=good&page=2` so the back button works.

Group icons come from `components/ui/icons.tsx`. Group state is always shown as
an icon and a word, never colour alone.

## 7. Hybrid page

- New route `GET /forecast/hybrid/runs/latest` returns the latest completed run
  for this tenant and industry, without `series`, plus `series_count`. It is
  registered before `/hybrid/runs/{run_id}`. The page loads it on open, so a
  result survives reload.
- The board with `source=hybrid` draws the hybrid P10/P50/P90 on each card. Page
  rows come from the stored `result` JSON with `jsonb_array_elements`, filtered to
  the page's SKU ids. No migration is needed.
- **Advice always comes from the normal forecast.** Scenario runs are excluded
  from decisions by design, and this stays true.
- **The trend adjustment appears once, at the top of the page, not on each card.**
  `quantile_adjuster.py:73` multiplies every SKU's median by the same `1 + α·ts`,
  so a line on each card would look SKU-specific when it is not. This differs from
  what was described in chat. The pop-up says: "Trend signals moved every SKU by
  the same +4%. This has not been proven to improve accuracy." It also lists the
  drivers from `explanation.drivers`.
- `ForecastChangeExplanation`, `TrendPanel` and the scenario totals stay, in a
  collapsed "How trends changed this forecast" section. `ForecastExplainer`
  collapses too. The "Unvalidated scenario" label stays visible.

## 8. Sales Analytics

- **Warehouse selector:** "All warehouses" plus one choice per warehouse, shown
  as chips up to 5 and as a select beyond that. Hidden below 2 named warehouses.
  It filters the KPI cards, sales chart, top products and today's totals.
- `summary`, `timeseries` and `top-products` gain `location=<code>`, matched on
  `lower(btrim(location))`. The cache key gains the code.
- `/branches` groups by `lower(btrim(location))`, counts the `UNASSIGNED_CODES`
  as unassigned, and adds `code`, display `name`, `share` and `change_pct`.
  `change_pct` follows the `previous_period` rule: null unless history reaches
  back to the start of the earlier window.
- **"Sales by warehouse" table:** warehouse, items sold, earned, share and change.
  A row opens to show SKUs from the new
  `GET /analytics/sales/branch-skus?location=&lookback_days=&offset=&limit=`, with
  product, SKU, items sold, earned, returns and group, highest first, 25 per page.
- `BranchSales` stays in place. Its chart was redesigned on 1 November, and the
  new table sits below it at full width.
- Mixed currencies stay separate, as today. An amount missing from the source is
  shown as unavailable.
- The unassigned count stays visible: "84 sales records have no warehouse name, so
  they aren't in this comparison."
- `SaleIngest` gains `location: str | None`, stored on the sale and included in
  the realtime event.

## 9. Inventory

- **New `GET /inventory/warehouses`:** one row per location code with name, kind,
  available, inbound, SKU count, needs stock, overstocked, unknown and latest
  update. It needs coverage across the catalogue, and `inventory_overview` is
  deliberately page-only, so this is a separate cached route. The table never
  waits for it.
- **Warehouse cards:** a card per warehouse, as in the mockup. Clicking one sets
  the existing location filter. Hidden below 2 warehouses.
- **Table:** one column per warehouse, showing available units and a short cover
  label such as "9 days, low", "Overstock" or "Not stocked". More than 6
  warehouses shows the 5 largest by available units, an "Other" column and the
  total. Row expansion and `StoreDetail` stay.
- `inventory_overview` matches `location` on the normalised code, so a card click
  finds every spelling of that warehouse.

## 10. Names

- `display_name(location)` in `locations.py` returns `name`, or a tidied version
  when `name` still equals `code` (`delhi-saket` becomes `Delhi Saket`). A name the
  user set in network settings always wins.
- The word used on screen comes from `Location.kind`: "Warehouse" unless every
  active location is a confirmed store ("Store"), or the kinds are mixed
  ("Location"). All current workspaces have `unconfirmed` locations, so they show
  "Warehouse". Existing "store" wording on Inventory follows the same rule.

## 11. Sample workspace

`sample-ethnicwear` has one warehouse and no warehouse names on its sales, so the
new views stay hidden there. `seed_sample_workspace.py` gains three fictional
warehouses with sales tagged to them. Reseeding clears that workspace's production
locks and shifts its forecast figures, so **it is not run without the user's
go-ahead**. Development testing uses `swecha-demo`, which has 3 locations and a
location on every sale.

## 12. States and errors

| Situation | What the user sees |
|---|---|
| No forecast yet | Today's "Refresh forecast" empty state, no board |
| No sales in 90 days | "Import sales to rank your SKUs", with a link to Integrations |
| Forecast too old | Board shows, advice is `blocked`, banner offers a refresh |
| One SKU has no forecast | Card shows past sales only, advice `blocked` with the reason |
| Stock missing or stale | Advice `blocked` with its age. Stock is never treated as zero |
| `why` route fails | Pop-up shows a retry, the card stays usable |
| Board route fails | `ErrorState` with retry. Run status and settings stay usable |
| Warehouse cards fail | Error in that area only, the table still works |
| Sales have no warehouse names | Selector and table hidden, today's page stays |

## 13. What does not change

- The Average-sales projection tab.
- The imported `ClientReports` view, which replaces the Sales page for those
  workspaces.
- The Decisions page and the decision engine's rules.
- The Buying Sheet's ranking, tiers and "Net to Produce". Its numbers can differ
  from a card: it uses fixed counts by product, and net has no safety buffer. The
  pop-up says this on `purchase_order` advice.
- Hybrid stays unable to create decisions or alerts.

## 14. Left for later

- A "moved from Good to Mid this week" label.
- Good/Mid/Low ranked separately per warehouse.
- A product-level view of the board.
- User-editable group percentages.

## 15. Testing

- **Pure units:** `sku_performance` (ties at a boundary, new SKUs, zero sellers,
  fewer than 5 SKUs, exact 20/50/30 splits), `plain_advice`, and the `working`
  rows adding up exactly, including MOQ rounding.
- **API:** each route, including empty, stale and mixed-currency cases. Tenant
  isolation is proved with the `app_role_db` fixture, because the `client` fixture
  connects as superuser.
- **Regression:** decisions refresh sets `decisions_refreshed_at`, and a failed
  refresh does not fail the forecast. Hybrid runs stay out of decisions.
- **Vitest:** card, sparkline (zero and gap weeks), each advice state, pop-up
  loading and errors, section paging, warehouse selector, table columns above and
  below 6 warehouses, and single-warehouse pages unchanged. `Forecasts.test.tsx`
  and `HybridForecasts.test.tsx` are updated for the new layout.
- **Browser:** verify on `swecha-demo` at 390, 768, 1280 and 1536px in light and
  dark, including hovering a sparkline. One Playwright path: open the board, open
  a pop-up, switch warehouse on Sales. `frontend/DESIGN.md` is updated.
- **Commands:** `npm run typecheck`, `npm run lint`, `npm test`, and
  `uv run pytest` with Docker running.

## 16. Delivery

| Stage | Scope | Done when |
|---|---|---|
| 1 | Ranking, advice, board routes, Forecast page, pop-up | `swecha-demo` shows real groups, advice and working |
| 2 | Hybrid latest route, Hybrid page on the board | A run survives reload and every SKU is reachable |
| 3 | Sales filter, branch SKUs, table, ingest location | Totals per warehouse match the sum of their SKUs |
| 4 | Warehouse route, cards, columns, names | Warehouse totals match the page total |
| 5 | Excel download, sample seed code, DESIGN.md | Reseed waits for the user's go-ahead |

**Commits:** this checkout holds much uncommitted work, including
`SalesAnalytics.tsx`, `ForecastChart.tsx`, `forecasts.py`, `sales_analytics.py`,
`export.py`, `main.py` and the chart picker. Every commit uses an explicit
pathspec. New files are committed normally. A changed file that already carries
other uncommitted work stays uncommitted and is listed for the user, so earlier
work is never bundled into these commits.
