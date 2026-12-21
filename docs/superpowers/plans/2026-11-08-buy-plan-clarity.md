# Buy Plan Clarity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the buy plan obvious: a server-computed plan summary on the Buying sheet (units to make, demand split, sold-out sizes, honest cost), a "Buy first" list, readable article headers, and the same buy plan on the Dashboard.

**Architecture:** A pure `plan_summary()` in `buying_sheet.py` runs inside `build_sheet` over the unlocked Winning and Moderate styles. It ships as `summary` on the existing `GET /buying-sheet` response. The React page renders it through two new presentational components. The dashboard reuses the same query key, so both screens show one number.

**Tech Stack:** FastAPI + frozen dataclasses (pure service), pytest (+ testcontainers for the loader), React 18 + TanStack Query + Tailwind, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-08-buy-plan-clarity-design.md`

## Global Constraints

- Fail honestly: unknown values are never shown as 0. Cost is `null` unless every size with units to make has a unit cost in one currency.
- Icons only from `frontend/src/components/ui/icons.tsx`.
- Keep the client's matrix, its `--rp-*` page palette and its vocabulary ("Net to Produce", "Winning", "Moderate").
- No synthetic or fallback data.
- Commit with explicit pathspecs only (`git commit -m … -- <paths>`). Never `git add -A`, stash or reset. `BuyingSheet.tsx`, `api/buyingSheet.ts`, `buying_sheet.py`, `buying_sheet_loader.py`, their tests, `PlanningBriefDashboard*.tsx` and `DESIGN.md` are untracked or already carry other uncommitted work. Edit them but **do not commit them**.
- Backend tests need Docker Desktop running. Run them with `cd backend && uv run pytest <file> -q -p no:cacheprovider`.
- Frontend unit tests: `cd frontend && npx vitest run <paths>`.

---

### Task 1: `plan_summary` in the pure service

**Files:**
- Modify: `backend/app/services/buying_sheet.py` (`SkuInput`, new `PlanSummary`, `plan_summary`, `BuyingSheet.summary`, `build_sheet`)
- Test: `backend/tests/test_buying_sheet.py`

**Interfaces:**
- Produces: `SkuInput.unit_cost: float | None = None`, `SkuInput.currency: str | None = None`; `PlanSummary` (fields in spec §3); `plan_summary(styles: Sequence[StyleBlock], costs: Mapping[str, tuple[float | None, str | None]]) -> PlanSummary`; `BuyingSheet.summary: PlanSummary | None = None`.

- [ ] **Step 1: Write the failing tests** (append to `tests/test_buying_sheet.py`):

```python
def test_summary_splits_demand_into_stock_order_and_make():
    sheet = build()  # 12 styles; style 0 winning, 1-10 moderate, 11 slow
    s = sheet.summary
    # each planned cell: forecast 45 days of 5/week = 32.14 -> shown 33; stock 2, on order 3, net 28
    assert s.units_to_make == 28 * 11
    assert s.demand == 33 * 11
    assert (s.from_stock, s.from_on_order) == (2 * 11, 3 * 11)
    assert s.from_stock + s.from_on_order + s.units_to_make == s.demand
    assert (s.articles_to_make, s.colours_to_make, s.surplus) == (11, 11, 0)


def test_summary_counts_surplus_and_skips_unknown_and_locked():
    # 3 in stock is above 7 days of cover (10 sold / 30 * 7 = 2.33), so not amber
    rows = [sku(i, in_stock=3) for i in range(12)]
    rows[0] = sku(0, in_stock=100)            # surplus: 100 + 3 - 33 = 70
    rows[1] = sku(1, in_stock=3, weekly_forecast=None)    # unknown net
    rows[2] = sku(2, in_stock=0)              # sold out, still selling
    rows[3] = sku(3, in_stock=1)              # amber: 1 < 10/30*7
    lock = LockInput("l", "4", "Black", {"M": 1}, (), 45, NOW.date(), "Asha", NOW)
    s = build(rows, locks=(lock,)).summary
    assert s.unknown_sizes == 1
    assert (s.sold_out_sizes, s.low_sizes) == (1, 1)
    assert s.surplus == 70
    # planned & known: styles 0,2,3,5..10 (4 locked, 1 unknown, 11 slow) = 9 cells
    assert s.demand == 33 * 9
    assert s.articles_to_make == 8  # style 0 needs nothing


def test_summary_cost_is_known_only_when_every_size_has_one_currency():
    costed = [sku(i, unit_cost=100.0, currency="INR") for i in range(12)]
    s = build(costed).summary
    assert (s.cost, s.cost_currency, s.cost_reason, s.sizes_missing_cost) == (28 * 11 * 100.0, "INR", None, 0)

    missing = [*costed[:11], sku(11)]
    missing[5] = sku(5)
    s = build(missing).summary
    assert (s.cost, s.cost_currency, s.cost_reason, s.sizes_missing_cost) == (None, None, "missing_cost", 1)

    mixed = [*costed]
    mixed[3] = sku(3, unit_cost=2.0, currency="USD")
    s = build(mixed).summary
    assert (s.cost, s.cost_reason) == (None, "mixed_currency")


def test_summary_merged_cell_with_different_costs_has_no_cost():
    rows = [sku(i, unit_cost=10.0, currency="INR") for i in range(12)]
    rows.append(sku(99, product_id="0", sku_code="STY-0-M-B", unit_cost=12.0, currency="INR"))
    s = build(rows).summary
    assert (s.cost, s.sizes_missing_cost) == (None, 1)


def test_summary_nothing_to_make_has_zero_cost_and_no_summary_when_not_ready():
    full = [sku(i, in_stock=500) for i in range(12)]
    s = build(full).summary
    assert (s.units_to_make, s.cost, s.cost_currency, s.cost_reason) == (0, 0.0, None, None)
    assert build(forecast_run_id=None).summary is None
```

- [ ] **Step 2: Run to verify failure**

Run: `cd backend && uv run pytest tests/test_buying_sheet.py -q -p no:cacheprovider -k summary`
Expected: FAIL. `SkuInput.__init__() got an unexpected keyword argument 'unit_cost'` or `'BuyingSheet' object has no attribute 'summary'`.

- [ ] **Step 3: Implement**

Add to `SkuInput` (end of class): `unit_cost: float | None = None` and `currency: str | None = None`.

Add after `BuyingSheet`'s fields: `summary: PlanSummary | None = None` (last field).

Add before `BuyingSheet`:

```python
@dataclass(frozen=True, slots=True)
class PlanSummary:
    """The buy plan in a few numbers, over unlocked Winning and Moderate colours."""

    units_to_make: int
    demand: int
    from_stock: int
    from_on_order: int
    surplus: int
    articles_to_make: int
    colours_to_make: int
    sold_out_sizes: int
    low_sizes: int
    unknown_sizes: int
    cost: float | None
    cost_currency: str | None
    sizes_missing_cost: int
    cost_reason: str | None
```

Add after `net_to_produce`:

```python
def shown_forecast(value: float) -> int:
    """Forecast as the sheet shows it: rounded up, like Net, so the rows add up."""
    return ceil(round(value, 6))


def _unit_cost(cell, costs) -> tuple[float, str] | None:
    found = {costs.get(sid, (None, None)) for sid in cell.sku_ids}
    if len(found) != 1:
        return None
    unit, currency = next(iter(found))
    return (unit, currency) if unit is not None and currency else None


def plan_summary(styles, costs) -> PlanSummary:
    demand = stock = order = surplus = 0.0
    make = articles = colours = sold_out = low = unknown = missing = 0
    spend, currencies = 0.0, set()
    for style in styles:
        style_make = 0
        for colour in style.colours:
            colour_make = 0
            for cell in colour.cells.values():
                sold_out += cell.broken == "red"
                low += cell.broken == "amber"
                if cell.to_order is None:
                    unknown += 1
                    continue
                need = shown_forecast(cell.forecast or 0)
                on_hand, inbound = cell.in_stock or 0, cell.on_order or 0
                covered = min(on_hand, need)
                demand += need
                stock += covered
                order += min(inbound, need - covered)
                surplus += max(0.0, on_hand + inbound - need)
                colour_make += cell.to_order
                if cell.to_order > 0:
                    unit = _unit_cost(cell, costs)
                    if unit is None:
                        missing += 1
                    else:
                        spend += cell.to_order * unit[0]
                        currencies.add(unit[1])
            colours += colour_make > 0
            style_make += colour_make
        make += style_make
        articles += style_make > 0
    reason = "missing_cost" if missing else "mixed_currency" if len(currencies) > 1 else None
    return PlanSummary(
        units_to_make=make,
        demand=round(demand),
        from_stock=round(stock),
        from_on_order=round(order),
        surplus=round(surplus),
        articles_to_make=articles,
        colours_to_make=colours,
        sold_out_sizes=sold_out,
        low_sizes=low,
        unknown_sizes=unknown,
        cost=None if reason else round(spend, 2),
        cost_currency=None if reason else next(iter(currencies), None),
        sizes_missing_cost=missing,
        cost_reason=reason,
    )
```

In `build_sheet`'s final `return BuyingSheet(...)`, add:

```python
        summary=plan_summary(
            (*winning, *moderate), {s.sku_id: (s.unit_cost, s.currency) for s in inputs.skus}
        ),
```

- [ ] **Step 4: Run the whole file**

Run: `cd backend && uv run pytest tests/test_buying_sheet.py -q -p no:cacheprovider`
Expected: all pass (existing + 5 new).

- [ ] **Step 5: No commit** (the file is untracked baseline work; see Global Constraints).

---

### Task 2: Loader passes unit cost and currency

**Files:**
- Modify: `backend/app/services/buying_sheet_loader.py` (SkuInput construction)
- Test: `backend/tests/test_buying_sheet_loader.py`

**Interfaces:**
- Consumes: `SkuInput.unit_cost`, `SkuInput.currency`, `BuyingSheet.summary` (Task 1)

- [ ] **Step 1: Failing test** (append):

```python
async def test_loader_passes_unit_cost_into_the_plan_summary(app_role_db, make_tenant):
    tenant = await make_tenant()
    async with app_role_db.session(str(tenant)) as session:
        await seed(session, tenant)
        await session.execute(text("UPDATE skus SET unit_cost = 250, currency = 'INR'"))
    sheet = await load(app_role_db, tenant)
    assert sheet.summary.units_to_make == 54 * 12
    assert (sheet.summary.cost, sheet.summary.cost_currency) == (54 * 12 * 250.0, "INR")
```

- [ ] **Step 2: Run, expect FAIL** (`cost` is `None` / `missing_cost`).

Run: `cd backend && uv run pytest tests/test_buying_sheet_loader.py -q -p no:cacheprovider -k unit_cost`

- [ ] **Step 3: Implement.** In the `SkuInput(...)` call, add:

```python
                unit_cost=float(sku.unit_cost) if sku.unit_cost is not None else None,
                currency=sku.currency,
```

- [ ] **Step 4: Run loader + API tests, expect PASS**

Run: `cd backend && uv run pytest tests/test_buying_sheet_loader.py tests/test_buying_sheet_api.py -q -p no:cacheprovider`

- [ ] **Step 5: No commit** (untracked baseline).

---

### Task 3: Frontend types and `PlanSummary` panel

**Files:**
- Modify: `frontend/src/api/buyingSheet.ts` (add `PlanSummary` type and `BuyingSheet.summary?`)
- Create: `frontend/src/components/buying/PlanSummary.tsx`
- Test: `frontend/src/components/buying/PlanSummary.test.tsx`

**Interfaces:**
- Produces: `export interface PlanSummary { units_to_make: number; demand: number; from_stock: number; from_on_order: number; surplus: number; articles_to_make: number; colours_to_make: number; sold_out_sizes: number; low_sizes: number; unknown_sizes: number; cost: number | null; cost_currency: string | null; sizes_missing_cost: number; cost_reason: 'missing_cost' | 'mixed_currency' | null }`; `BuyingSheet.summary?: PlanSummary | null`.
- Produces: `PlanSummaryPanel({ summary, horizon, onHorizon, onShowSoldOut }: { summary: PlanSummary; horizon: Horizon; onHorizon: (h: Horizon) => void; onShowSoldOut: () => void })`.

- [ ] **Step 1: Failing tests** covering: the headline "8,837 units to make" and "across 84 colours in 42 articles"; the expected-demand sentence; the bar's accessible label; legend values; a button "Show the 25 sold-out sizes" that calls `onShowSoldOut`; the cost text "Add unit costs to see the cost" with "12 sizes have no unit cost"; the mixed-currency text; the formatted cost when known; "Nothing to make for the next 45 days"; "Units to make could not be worked out" when everything is unknown; the unknown note; the surplus note; the horizon radio calling `onHorizon(30)`.

- [ ] **Step 2: Run, expect FAIL** (module not found).

Run: `cd frontend && npx vitest run src/components/buying/PlanSummary.test.tsx`

- [ ] **Step 3: Implement `PlanSummary.tsx`** with the layout from spec §4.2: a `section` labelled "Your plan for the next N days" holding the heading row with `HorizonToggle`, a two-column grid (`lg:grid-cols-[minmax(0,2fr)_minmax(15rem,1fr)]`), the headline, an expected-demand sentence, a stacked `role="img"` bar (stock `bg-slate-300 dark:bg-slate-500`, on order `bg-emerald-200 dark:bg-emerald-800`, make `bg-[var(--rp-accent)]`), a legend `ul` with swatches and exact units, unknown and surplus notes, and a `dl` of three facts (sold out with a show button, running low, estimated cost via `useFormattedCurrency().formatPrice(cost, currency, { compact: true })`).

- [ ] **Step 4: Run, expect PASS.**

- [ ] **Step 5: Commit** `PlanSummary.tsx` and its test only (new files):
`git add frontend/src/components/buying/PlanSummary.tsx frontend/src/components/buying/PlanSummary.test.tsx && git commit -m "feat(buying): add the plan summary panel" -- frontend/src/components/buying/PlanSummary.tsx frontend/src/components/buying/PlanSummary.test.tsx`

---

### Task 4: `BuyFirst` list

**Files:**
- Create: `frontend/src/components/buying/BuyFirst.tsx`
- Test: `frontend/src/components/buying/BuyFirst.test.tsx`

**Interfaces:**
- Produces: `export interface SoldOutSize { style: StyleBlock; tier: 'winning' | 'moderate'; colour: string; size: string; cell: SizeCell }`, `export function soldOutSizes(winning: StyleBlock[], moderate: StyleBlock[]): SoldOutSize[]` (red cells, most sold first, then name, colour and size order), `export function BuyFirst({ items, onShow, onShowAll }: { items: SoldOutSize[]; onShow: (item: SoldOutSize) => void; onShowAll: () => void })`. Renders nothing when `items` is empty and shows at most 6.

- [ ] **Step 1: Failing tests**: ordering by sold (descending); the cap of 6 with "Show all 7 in the table" calling `onShowAll`; an item button named "Show Kurti, Black, M in the table" calling `onShow` with that item; "Make 154" text; an unknown Net showing "Forecast too short"; empty input rendering nothing.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** both new files with a pathspec: `feat(buying): list sold-out sizes to buy first`.

---

### Task 5: Article header shows units to make and sold-out count

**Files:**
- Modify: `frontend/src/components/buying/MatrixTable.tsx` (style header row)
- Test: `frontend/src/components/buying/MatrixTable.test.tsx`

- [ ] **Step 1: Failing test**: in plan mode, a style whose totals give `to_order` 693 and which has two red cells shows "Make 693 units" and "2 sold out" in its header row. A style with `unknown_metrics: ['to_order']` shows no "Make". Slow mode shows neither.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**: inside `.rp-style-title`, after the badges, add `<span className="rp-reason">Make <strong>{format(n)}</strong> units{partial ? ' (partial)' : ''}</span>` when `mode === 'plan'` and `to_order` is known, plus `<span className="rp-broken-red">{k} sold out</span>` when k > 0.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `MatrixTable.tsx` and its test with a pathspec (both are tracked and otherwise clean): `feat(buying): show units to make on each article`.

---

### Task 6: Compose the Buying sheet page

**Files:**
- Modify: `frontend/src/pages/BuyingSheet.tsx`
- Test: `frontend/src/pages/BuyingSheet.test.tsx`

**Interfaces:**
- Consumes: `PlanSummaryPanel` (Task 3), `BuyFirst` and `soldOutSizes` (Task 4).

- [ ] **Step 1: Failing tests**: with `summary` in the data, the page shows "8,837 units to make", the horizon toggle sits inside the plan panel, and the legend says "Sold out, still selling". Choosing a Buy first item sets the search to the article code and selects its tab. "Show all" turns on "Broken sizes only". Without `summary`, the panel is absent and the toggle still works (the existing test).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**: replace the three formula lines with a meta line plus the legend row; render `PlanSummaryPanel` and `BuyFirst` above the tabs when `sheet.state === 'ready' && sheet.summary`; lift `search` and `brokenOnly` handling so `onShow`/`onShowAll` can set them; scroll the table region into view with `?.scrollIntoView?.({ block: 'start' })`.
- [ ] **Step 4: Run page + buying component tests, expect PASS.**
- [ ] **Step 5: No commit** (untracked baseline).

---

### Task 7: Dashboard buy plan

**Files:**
- Create: `frontend/src/components/dashboard/BuyPlanBrief.tsx` (exports `useBuyPlan()` and `BuyPlanBrief`)
- Test: `frontend/src/components/dashboard/BuyPlanBrief.test.tsx`
- Modify: `frontend/src/components/dashboard/PlanningBriefDashboard.tsx` (insert brief, subtitle), `frontend/src/components/dashboard/PlanningBriefDashboard.test.tsx` (mock `@/api/buyingSheet`)
- Modify: `frontend/src/api/planningKeys.ts` (add `["buying-sheet"]`) and its test if one exists

- [ ] **Step 1: Failing tests**: ready → "8,837 units to make", "across 42 articles", "25 sizes sold out and still selling", link "Open buying sheet" to `/workspace/buying-sheet`; nothing to make → "Stock and orders cover the next 45 days."; not ready → the reason; error → "Buy plan unavailable" (never 0); dashboard with no decisions and a ready plan shows the subtitle "Your buy plan is ready. Decisions appear after Recompute."; `PLANNING_KEYS` contains `["buying-sheet"]`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** using query key `['buying-sheet', industry, 45]` and `retry: false`.
- [ ] **Step 4: Run dashboard + brief + planningKeys tests, expect PASS.**
- [ ] **Step 5: Commit** only `BuyPlanBrief.tsx`, its test and `planningKeys.ts` (+ test) with pathspecs. Leave `PlanningBriefDashboard*` uncommitted.

---

### Task 8: Verify and document

- [ ] Full checks: `cd frontend && npm run typecheck && npm run lint && npx vitest run`; `cd backend && uv run pytest tests/test_buying_sheet*.py -q -p no:cacheprovider`.
- [ ] Live on `sample-ethnicwear` (stack on :5180/:8020): Buying sheet at 1440, 768 and 390 px, light and dark. Reconcile the headline with the summed Net rows through the API. Click a Buy first item and "Show all". Check the dashboard brief.
- [ ] Add one paragraph on the plan summary and Buy first to `frontend/DESIGN.md` (uncommitted file).
- [ ] Write `docs/audit/2026-11-08-buy-plan-clarity.md` with the evidence. Commit it with the spec and plan.
