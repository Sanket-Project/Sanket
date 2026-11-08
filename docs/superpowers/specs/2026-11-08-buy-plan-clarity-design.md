# Buy plan clarity — design

Date: 2026-11-08 · Path: architectural (API shape change, several screens)
Status: decided without a live review. The user asked for the work to go
ahead while they were away ("I won't be there to check your workflow, so
proceed with the implementation"), so every decision below was made by the
agent and is recorded here for review afterwards.

## 1. Problem

A customer opens Sanket to answer one question: **what should I buy (or make)
next, and why?** The answer already exists in the data. The Buying sheet
works out Net to Produce for every article, colour and size from the forecast,
current stock and stock on order. But the screens make the customer dig for
it. This was checked live on the `sample-ethnicwear` workspace on 8 November
2026:

| Where | What the customer sees | Why it hurts |
|---|---|---|
| Buying sheet | Three grey lines of formula text, then a 42-article, 4-rows-per-colour table | Nothing says the plan is **8,837 units to make over 45 days**. The total has to be added up by hand |
| Buying sheet | 25 sizes are sold out and still selling, flagged as small red numbers inside the table | The most urgent buys are scattered across about 170 table rows |
| Buying sheet | No money anywhere | The finance question, "what will this cost?", has no answer, even for workspaces whose SKUs carry a unit cost |
| Buying sheet | Article header rows show only code and name | You cannot see which article needs the most units without reading every Net row |
| Dashboard | "No open order decision currently requires approval", "Orders due 0", "Add sales history and stock to prepare your next order" | This contradicts the Buying sheet, which asks for thousands of units. The dashboard reads only Decisions, which stay empty until someone presses Recompute |

The workflow and data flow are correct, and the user asked that they stay
intact. This work changes how the existing plan is **presented**. It adds no
new forecasting and no new ordering logic.

## 2. Decisions

1. **One source of truth.** Every new number comes from the existing Buying
   sheet calculation (`build_sheet`). The dashboard reuses the same request,
   so the two screens can never disagree.
2. **The server computes the summary.** It is a pure function, unit tested,
   added to the `/buying-sheet` response as `summary`. The browser does not
   add up 400 cells, and a future export or email can reuse it.
3. **Cost only when it is honest.** Estimated cost = Σ Net × unit cost. It is
   shown only when every size that needs units has a unit cost in one currency.
   Otherwise it says how many sizes are missing a cost (AGENTS.md: fail
   honestly). The Decisions page already treats missing cost this way.
4. **Keep the client's table.** The matrix layout, its green page palette and
   its vocabulary ("Net to Produce", "Winning", "Moderate") came from the
   client brief of 30 October and stay. New elements use the page's own
   `--rp-*` tokens.
5. **Plain words first, detail on demand.** Following AGENTS.md §6 ("explain
   … in language simple enough for a five-year-old"): headline sentence, then
   one picture, then the table.
6. **Decisions page, Forecasts board and navigation are untouched.** The
   board was redesigned with the user on 2 November. Decisions and the Buying
   sheet use different maths (reorder policy versus horizon Net), and merging
   them is a product decision for the user, not a presentation fix. It is
   listed in §8 as a follow-up.

## 3. The summary (backend)

New pure dataclass `PlanSummary` in `app/services/buying_sheet.py`, computed
by `build_sheet` over **unlocked Winning and Moderate** colours: the same rows
the procurement export uses. Slow-Moving and In Production are not part of
the buy plan.

| Field | Meaning |
|---|---|
| `units_to_make` | Σ Net to Produce over cells whose Net is known |
| `demand` | Σ displayed forecast (each cell rounded up, as on screen) over cells whose Net is known |
| `from_stock` | Σ min(stock, cell demand) |
| `from_on_order` | Σ min(on order, cell demand − from stock) |
| `surplus` | Σ max(0, stock + on order − cell demand): units beyond what the horizon needs |
| `articles_to_make`, `colours_to_make` | Articles and colours with a Net above 0 |
| `sold_out_sizes` | Cells flagged red: none in stock, still selling |
| `low_sizes` | Cells flagged amber: under 7 days of stock |
| `unknown_sizes` | Cells whose Net could not be worked out |
| `cost` | Σ Net × unit cost, or `null` (see below) |
| `cost_currency` | ISO code when `cost` is known |
| `sizes_missing_cost` | Cells with Net above 0 whose unit cost is unknown |
| `cost_reason` | `null`, `missing_cost`, `mixed_currency`, or `unknown_units` (no size could be worked out, so even "nothing to buy" would be a guess) |

For each known cell, `from_stock + from_on_order + Net` equals the cell's
displayed demand whenever stock and on-order are whole numbers. That makes the
demand bar add up exactly.

A cell can merge several SKUs. Its unit cost is known only when every merged
SKU has the same cost in the same currency. Otherwise the cell counts as
missing a cost. `cost` is `null` when any cell with units to make lacks a cost,
or when currencies differ. When nothing needs making, `cost` is `0` and
`cost_currency` is `null`.

`SkuInput` gains `unit_cost: float | None = None` and
`currency: str | None = None`. The loader fills them from `skus.unit_cost` and
`skus.currency`. `BuyingSheet.summary` is `None` unless the state is `ready`.

## 4. Buying sheet page

Top to bottom:

1. **Header**: unchanged title and export buttons. The three formula lines
   are replaced by one quiet line: "Forecast updated 8 Nov, 6:20 pm ·
   Sheet worked out 8 Nov, 6:21 pm".
2. **Plan summary** (`components/buying/PlanSummary.tsx`), one panel:
   - Top row: "Your plan for the next" plus the 30/40/45-day toggle, which
     moves here from below the header because the horizon belongs to the plan.
   - Headline: **8,837 units to make** · "across 84 colours in 42 articles".
     With nothing to make: "Nothing to make for the next 45 days. Stock and
     orders already cover expected demand."
   - **Demand bar**: one stacked bar of the expected demand, split into
     *covered by stock* (neutral), *already on order* (light green) and
     *to make* (page green). Under it, a legend with exact units, plus the
     sentence "Expected demand: 23,963 units over 45 days." When `surplus`
     is above 0, a muted note says that many units in stock are more than
     those sizes need, which is why their stock cannot cover other sizes.
   - **Side facts** (stacked on wide screens, a row on narrow ones):
     - Sold out and still selling: 25 sizes. "Show broken sizes in the table"
       turns on the client's existing "Broken sizes only" filter. It is named
       for that filter, which also matches amber sizes and whole articles.
       The label promises no more than the filter does.
     - Running low (under 7 days of stock): 2 sizes.
     - Estimated cost: ₹4.2L, or "Add unit costs to see the cost" with
       "12 sizes have no unit cost", or "Costs use more than one currency".
   - When `unknown_sizes` > 0: "N sizes could not be worked out. They are not in
     these totals or the export." This replaces the old paragraph, which now
     shows only when there is no summary or nothing is known.
   - When no size is known, all three facts say "Not known", never "None" or
     "Nothing to buy".
   - The title and text use the horizon the numbers were worked out for. While a
     new horizon loads, the panel dims and is `aria-busy`. A converted cost
     carries the app's conversion note.
3. **Buy first** (`components/buying/BuyFirst.tsx`): up to 6 sold-out sizes,
   most-sold first, each "Article · Colour · Size — sold 57 in the last 30
   days, none in stock → **make 154**". Choosing one selects its tab, clears
   the filters, and shows only that article, matched by product id rather
   than by a code search that could also match look-alike codes. A status line
   then reads "Showing X only" with **Show all articles**, and focus moves to
   the table. With more than six sold-out sizes, the subtitle reads "6 of 25"
   and "Show broken sizes in the table" applies the filter. The section is
   hidden when nothing is sold out. A size whose Net is unknown says why ("Forecast too short")
   instead of a number.
4. **How to read the table**: a one-line legend above the tabs. "Net to
   Produce = Forecast − Current stock − On order, worked out for each size and
   never below zero", followed by a red chip "Sold out, still selling", an
   amber chip "Under 7 days of stock left" and "All figures are units across
   the whole company".
5. **Tabs and table**: unchanged, except that each article header row adds, on
   the right, "Make 693 units" and, when present, "2 sold out". The existing
   coverage and missing-variant notices stay.

Every new number uses tabular figures and `toLocaleString`. Colour is never
the only signal: chips carry words, and the bar has a text legend.

## 5. Dashboard

New `components/dashboard/BuyPlanBrief.tsx`, placed inside the planning
("Stock actions") card directly under the Stockout risk and Orders due
tiles. It uses the same query as the Buying sheet,
`['buying-sheet', industry, 45]`, so opening the sheet afterwards is
instant.

- Ready with units to make: "Buy plan · next 45 days", **8,837 units to make
  across 42 articles**, "25 sizes sold out and still selling", and an
  **Open buying sheet** link.
- Ready with nothing to make: "Stock and orders cover the next 45 days."
  If some sizes are unknown, it says "Nothing to make for the sizes worked out"
  plus "N sizes could not be worked out". The count also shows under a positive
  plan.
- Not ready: the sheet's own reason with an **Open buying sheet** link.
- Request failed: "Buy plan unavailable". Never zero.

`["buying-sheet"]` joins `PLANNING_KEYS` (`api/planningKeys.ts`). The sheet is
built from stock, sales, the forecast and open decisions, so **Refresh brief**,
imports and accepted decisions must refresh it with the other planning screens.

When there is no open decision but the buy plan is ready, including one with
nothing to make, the card's subtitle no longer says "Add sales history and
stock to prepare your next order". It says "Your buy plan is below. Decisions
appear after Recompute."

## 6. Error and empty states

| Situation | Result |
|---|---|
| Sheet not ready | No summary panel. The existing "Buying sheet is not ready" state stays |
| Every cell unknown | Headline "Units to make could not be worked out", bar hidden, reason count shown |
| No cost on any SKU | "Add unit costs to see the cost" |
| Mixed currencies | "Costs use more than one currency" |
| Old server without `summary` | Panel hidden; the page works as before |

## 7. Testing

TDD throughout.

- **Backend, pure** (`tests/test_buying_sheet.py`): totals and the demand split,
  surplus, locked colours excluded, Slow-Moving excluded, unknown cells
  excluded from totals and counted, red and amber counts, cost known, missing
  cost, mixed currency, merged cells with different costs, nothing to make,
  `summary` is `None` when not ready.
- **Backend, loader** (`tests/test_buying_sheet_loader.py`): unit cost and
  currency reach `SkuInput`.
- **Frontend (Vitest)**: PlanSummary (headline, bar legend, nothing to make,
  cost states, sold-out filter button); BuyFirst (order, cap, navigation,
  unknown Net, hidden when empty); MatrixTable header totals; BuyingSheet page
  (summary present, legend text, old payload without summary);
  BuyPlanBrief (ready, nothing to make, not ready, error); dashboard subtitle.
- **Live**: the `sample-ethnicwear` workspace in the Browser pane at 1440, 768
  and 390 px in light and dark. Reconcile the headline with the sum of the
  table's Net rows.

## 8. Out of scope and follow-ups

- Reconciling Decisions (`purchase_order`, reorder policy) with the Buying
  sheet's Net to Produce. The same "what to buy" question has two answers in
  the navigation. That needs a product decision.
- Per-warehouse buy plans. The sheet is company-wide by design.
- Cost in the procurement export and the daily email.
