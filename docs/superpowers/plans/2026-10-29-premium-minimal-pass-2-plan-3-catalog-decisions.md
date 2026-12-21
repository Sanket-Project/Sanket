# Premium Minimal Pass 2 — Plan 3: Catalog/stock and Decisions groups onto the kit

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move workflow group 3 (Catalog and stock: Inventory, Products, Skus,
ProductDetail, SkuDetail) and group 4 (Decisions: Decisions, ShortageAlerts,
FinancialImpact, ROIDashboard, TrendAnalysis) onto the shared kit, and fix the
data-honesty and accessibility defects found in those screens.

**Architecture:** One backward-compatible kit extension first (`Table`
expandable rows and page-safe select-all), then the review harness learns to
serve these screens with labelled synthetic data so they can be captured.
Each screen task replaces hand-built tables, selects, pill toggles, loaders and
KPI blocks with kit components, keeps every control's accessible name, and
replaces inferred zeros with "—" plus a reason. Where a kit control changes a
control's *role* (pill buttons → `SegmentedControl` radios), the test query
changes from `button` to `radio` with the same name and an equally strong
assertion (`aria-checked` instead of an active class).

**Tech Stack:** React 18, TypeScript 5.6, Vite 5, Tailwind 3.4, Recharts 2.13,
TanStack Query 5, Vitest 2 + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-29-premium-minimal-pass-2-design.md`
(§2 DataTable, §3 rows 3–4, §4, §5). Previous plans:
`…-plan-1-kit.md`, `…-plan-2-sales-forecasts.md`. Plan 4 (groups 5–7: data,
admin, entry/industry) follows; it also removes `KPICard`, whose last callers
after this plan are the five industry dashboards.

## Global Constraints

- No backend, API-contract, schema, auth, tenancy or industry-scope changes. `src/api/*` is consumed as is.
- No new runtime dependency.
- Icons import only from `@/components/ui/icons`. No inline `<svg>` icons, no emoji used as icons (including toast `icon` options).
- Missing data renders as unavailable ("—" plus a reason), never as 0. Observed zeros render as 0.
- No delta, trend arrow or percentage unless the API supplies it or it is computed from two real values with a nonzero base.
- Palette: tokens only. No raw hex, no `rgba(...)` literals, no `violet`/`purple`/`indigo` classes in touched files. Status colours use rose/amber/emerald/sky with a `dark:` variant.
- Every existing control keeps its accessible name. Destructive actions stay behind `ConfirmDialog`.
- No hardcoded demonstration data in production code. Fixtures stay in `e2e/` and are visibly labelled.
- Motion: 140ms feedback (`duration-fast`), 200ms disclosures (`duration-base`); no decorative `animate-pulse`/`animate-bounce`/`animate-fade-in` in touched files (loading skeletons and a spinning refresh icon while busy excepted).
- Every commit ends with: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Commit with explicit pathspecs (`git commit -m … -- <paths>`): the index holds unrelated staged backend work. Never `git add -A`, `git commit -a`, stash or reset.
- Run commands from `frontend/`. Single test: `npx vitest run <path>`. Full suite: `npx vitest run`. Typecheck: `npx tsc --noEmit`.
- Baseline (end of Plan 2, `d961cb3`): `tsc` clean; Vitest 96 files / 452 tests passing.

## Decisions made while writing this plan

- **Inventory expansion** needs per-row disclosure. `Table` gains an optional
  `expandedRow` render instead of Inventory keeping a hand-built table.
- **Products and SKUs keep their grid view.** The list view becomes a
  `DataTable` with `selection`; the grid stays cards (images are the point of
  that view). Both views fix a nested-interactive defect: a checkbox inside a
  `<button>`.
- **SKUs list reads the whole catalogue** (`skusApi.listAll`, as Products
  already does). Today it reads the first 200 rows and labels that "Total
  SKUs", which understates large catalogues.
- **SkuDetail keeps its existing forecast behaviour** (it calls
  `forecastsApi.generate` on mount and on horizon change). Changing that is a
  product decision outside this pass; it is listed under "Flagged, not
  changed" at the end and in the verification file.

---

### Task 1: DataTable — expandable rows and page-safe select-all

Inventory needs a disclosure row under a SKU. Products, SKUs and Inventory need
"select all" to add or remove only the visible rows, so selections made on
other pages survive (today `Table` replaces the whole set). Inventory names its
select-all checkbox "Select all SKUs on page".

**Files:**
- Modify: `frontend/src/components/ui/Table.tsx`
- Modify: `frontend/DESIGN.md` (Components table, DataTable row)
- Test: `frontend/src/components/ui/Table.test.tsx`

**Interfaces:**
- Produces: `Props<T>.expandedRow?: (row: T) => ReactNode` — non-null content renders as a full-width row directly under that row (desktop) or under the card's fields (mobile cards).
- Produces: `Selection<T>.allLabel?: string` (default `"Select all rows"`).
- Changes: select-all now toggles only the rows passed in, preserving other keys in `selection.selected`.

- [ ] **Step 1: Write the failing tests** — append to `Table.test.tsx`:

```tsx
it("renders expanded content in a full-width row under its row", () => {
  render(<Table data={rows} columns={cols} rowKey={(r) => r.id}
    expandedRow={(r) => (r.id === "a" ? <p>Stores for Tee</p> : null)} />);
  const all = screen.getAllByRole("row");
  expect(all).toHaveLength(5); // header, Tee, Tee's expansion, Dress, Jacket
  const cell = within(all[2]).getByRole("cell");
  expect(cell).toHaveAttribute("colspan", "2");
  expect(cell).toHaveTextContent("Stores for Tee");
});

it("select-all adds and removes only the visible rows and keeps other pages' selections", () => {
  const onChange = vi.fn();
  const view = (selected: Set<string>) => <Table data={rows} columns={cols} rowKey={(r) => r.id}
    selection={{ selected, onChange, allLabel: "Select all SKUs on page" }} />;
  const { rerender } = render(view(new Set(["z"])));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all SKUs on page" }));
  expect([...onChange.mock.calls[0][0]].sort()).toEqual(["a", "b", "c", "z"]);
  rerender(view(new Set(["a", "b", "c", "z"])));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all SKUs on page" }));
  expect([...onChange.mock.calls[1][0]]).toEqual(["z"]);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/components/ui/Table.test.tsx`
Expected: FAIL — 4 rows instead of 5; no checkbox named "Select all SKUs on page".

- [ ] **Step 3: Implement** in `Table.tsx`

Imports: `import { Fragment, useMemo, useState, type ReactNode } from "react";`

`Selection<T>` gains:
```ts
  /** Accessible name of the select-all checkbox. */
  allLabel?: string;
```
`Props<T>` gains:
```ts
  /** Content under a row: a full-width row on desktop, below the fields on cards. Return null for none. */
  expandedRow?: (row: T) => ReactNode;
```
Add `expandedRow` to the destructured props. Replace `allSelected`/`toggleAll`:
```ts
  const visibleKeys = rows.map(rowKey);
  const allSelected = selection ? visibleKeys.length > 0 && visibleKeys.every((k) => selection.selected.has(k)) : false;
  // Only the rows on screen change; keys selected on other pages stay selected.
  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    visibleKeys.forEach((k) => (allSelected ? next.delete(k) : next.add(k)));
    selection.onChange(next);
  };
```
Header checkbox: `aria-label={selection.allLabel ?? "Select all rows"}`.

Cards branch — after the closing `</dl>` inside each `<li>`:
```tsx
{(() => { const extra = expandedRow?.(row); return extra ? <div className="mt-3">{extra}</div> : null; })()}
```
Desktop branch — wrap each row in a keyed `Fragment` and move `key` off the `<tr>`:
```tsx
: rows.map((row, i) => {
    const key = rowKey(row);
    const extra = expandedRow?.(row);
    return (
      <Fragment key={key}>
        <tr tabIndex={/* unchanged */} onClick={/* unchanged */} onKeyDown={/* unchanged */} className={/* unchanged */}>
          {/* selection cell and column cells unchanged */}
        </tr>
        {extra && (
          <tr className="border-b border-line last:border-0">
            <td colSpan={columns.length + (selection ? 1 : 0)} className="p-0">{extra}</td>
          </tr>
        )}
      </Fragment>
    );
  })}
```

- [ ] **Step 4: DESIGN.md** — in the Components table, append to the `DataTable` row's notes: "`expandedRow` for per-row disclosure; `selection.allLabel` names the select-all box, which toggles only the visible rows."

- [ ] **Step 5: Run tests, typecheck**

Run: `npx vitest run src/components/ui/Table.test.tsx && npx tsc --noEmit`
Expected: PASS (9 tests), tsc clean. The existing "selects rows and all rows" test still passes (adding visible rows to `{a}` gives `{a,b,c}`).

- [ ] **Step 6: Commit**

```bash
git add src/components/ui/Table.tsx src/components/ui/Table.test.tsx DESIGN.md
git commit -m "feat(ui): DataTable expandable rows and page-safe select-all" -- src/components/ui/Table.tsx src/components/ui/Table.test.tsx DESIGN.md
```

---

### Task 2: Review harness serves groups 3–4 with labelled synthetic data

`fixture=planning` serves no catalogue, stock overview, financial, ROI, trend or
rule data, so captures of these screens would only show unavailable states.
ProductDetail and SkuDetail mount at `/workspace` with no `:id`, so they spin
forever.

**Files:**
- Modify: `frontend/e2e/planning-fixture.ts`
- Modify: `frontend/e2e/design-harness.tsx`

**Interfaces:**
- Produces: harness URLs `/e2e/review.html?screen=ProductDetail&fixture=planning` (product `review-product-1`) and `…screen=SkuDetail&fixture=planning` (SKU `REVIEW-001`).
- Fixture ids: products `review-product-1`, `review-product-2`; SKU ids equal codes `REVIEW-001`…`REVIEW-005`.

- [ ] **Step 1: Harness detail routes** — in `design-harness.tsx`, after the `screens` map:

```tsx
const detailRoute: Record<string, [string, string]> = {
  ProductDetail: ["products/:id", "/workspace/products/review-product-1"],
  SkuDetail: ["skus/:id", "/workspace/skus/REVIEW-001"],
};
const [detailPath, entry] = detailRoute[screenName ?? ""] ?? [null, "/workspace"];
```
and in the render: `initialEntries={[entry]}` and
```tsx
<Route path="/workspace" element={<AppShell />}>{detailPath ? <Route path={detailPath} element={content} /> : <Route index element={content} />}</Route>
```

- [ ] **Step 2: Fixture data** — in `planning-fixture.ts`, above `installPlanningFixture`, add (synthetic; nulls are deliberate so unavailable paths render):

```ts
const now = "2026-10-26T08:00:00Z";
const products = [
  { id: "review-product-1", tenant_id: "review", industry: "fashion", external_id: "RV-P1", name: "Review linen shirt", brand: "Review brand", category: "Shirts", subcategory: "Linen", status: "active", attributes: { fabric: "Linen" }, created_at: now, updated_at: now },
  { id: "review-product-2", tenant_id: "review", industry: "fashion", external_id: "RV-P2", name: "Review cotton kurta", brand: null, category: "Kurtas", subcategory: null, status: "seasonal", attributes: {}, created_at: now, updated_at: now },
];
const skus = codes.map((code, i) => ({ id: code, tenant_id: "review", product_id: i < 3 ? "review-product-1" : "review-product-2", industry: "fashion", sku_code: code, external_id: null, gtin: null, description: `Review SKU ${i + 1}`, unit_cost: i === 4 ? null : 400 + i * 50, unit_price: i === 4 ? null : 900 + i * 100, currency: "INR", lead_time_days: [14, 30, 50, null, 21][i], moq: 10, safety_stock: [20, 15, null, 30, 10][i], reorder_point: [30, 30, null, 40, 25][i], attributes: {}, is_active: i !== 3, created_at: now, updated_at: now }));
const stores = ["Hyderabad", "Warangal"];
const coverage = { industry: "fashion", as_of: "2026-10-26", skus: codes.map((code, i) => ({ sku_id: code, sku_code: code, lead_time_days: 14, lead_time_assumed: i === 2, demand: { basis: "forecast", weekly_units: 50, run_id: "synthetic-review", reason: "Synthetic review fixture" }, sku_wide: { available_units: 20 + i * 50, inbound_units: 0, cover_days: [3, 8, 10, 30, 90][i], status: statuses[i], reason: "Synthetic review fixture" }, locations: stores.map((location, j) => ({ location, available_units: 10 + i * 25, on_hand_units: 10 + i * 25, inbound_units: j * 5, as_of: "2026-10-26", stock_stale: false, location_demand: { weekly_units: 25, weeks_observed: 12, basis: "location_sales" }, cover_days: i === 1 && j === 1 ? null : [3, 8, 10, 30, 90][i], status: i === 1 && j === 1 ? null : statuses[i], reason: "Synthetic review fixture", demand_basis: "forecast" })) })) };
const levels = codes.flatMap((code, i) => stores.map((location, j) => ({ sku_id: code, sku_code: code, location, on_hand_units: 10 + i * 25, inbound_units: j * 5, reserved_units: 0, available_units: 10 + i * 25, as_of: "2026-10-26", source: "csv" })));
const overview = { industry: "fashion", offset: 0, limit: 25, total_skus: 5, total_positions: 10, totals: { available_units: levels.reduce((s, l) => s + l.available_units, 0), inbound_units: levels.reduce((s, l) => s + l.inbound_units, 0) }, locations: stores, skus: codes.map((code, i) => ({ sku_id: code, sku_code: code, product_name: i < 3 ? "Review linen shirt" : "Review cotton kurta" })), levels, coverage, recommendations: [{ sku_id: "REVIEW-001", location: "Hyderabad", headline: "Review Hyderabad order" }] };
const decision = (i: number) => ({ id: `review-decision-${i}`, sku_id: codes[i], sku_code: codes[i], kind: "purchase_order", status: "open", urgency: i === 0 ? "critical" : "high", headline: `Raise a purchase order for ${60 + i * 20} units`, recommended_units: 60 + i * 20, baseline_units: 80 + i * 20, accepted_units: null, confidence: 72 - i * 20, confidence_band: i === 0 ? "moderate" : "low", currency: "INR", unit_cost: i === 0 ? 400 : null, unit_price: 900, reasons: [{ code: "cover", text: "Stock cover is shorter than the supplier lead time." }], economics: { currency: "INR", capital_committed: i === 0 ? 24000 : null, revenue_protected: 9000 }, inputs: { lead_time_days: 14, review_period_days: 28, protection_days: 42, service_level: 0.95, z: 1.64, demand_p50_over_window: 60, demand_p90_over_window: 72, sigma_over_window: 5, safety_stock_units: 9, order_up_to: 69, on_hand_units: 3, reserved_units: 0, inbound_units: 0, position_units: 3, days_of_cover: 3 + i, moq: 10, unit_cost: i === 0 ? 400 : null, unit_price: 900, lead_time_assumed: i === 1, forecast_horizon_weeks: 12, holding_cost_pct: 0.25 }, linked_alert_id: null, created_at: now, decided_at: null, expires_at: null });
const decisions = { industry: "fashion", status: "open", count: 2, decisions: [decision(0), decision(1)], totals: { purchase_orders: 2, units_to_order: 140, capital_committed: null, working_capital_released_vs_baseline: null, revenue_protected: 18000, money_complete: false, critical: 1, currency: "INR" } };
const money = (n: number) => ({ INR: { revenue_at_risk: n, excess_inventory_cost: n / 4, total_impact: n * 1.25, holding_cost_annual: n / 2, stockout_exposure_cost: n, total_impact_cost: n } });
const financialImpact = { industry: "fashion", horizon_weeks: 12, run_id: "synthetic-review", currency: "INR", total_revenue_at_risk: 18000, total_excess_cost: 4500, net_impact: 22500, totals_by_currency: money(18000), by_sku: codes.slice(0, 4).map((code, i) => ({ sku_id: code, sku_code: code, currency: "INR", unit_price: 900 + i * 100, unit_cost: 400 + i * 50, p50_demand: 60 + i * 10, p90_demand: 72 + i * 12, safety_stock: 20, revenue_at_risk: 4000 + i * 500, excess_inventory_cost: 1000, total_impact: 5000 + i * 500 })) };
const costAnalysis = { industry: "fashion", holding_cost_pct: 0.25, currency: "INR", totals: { annual_holding_cost: 9000, stockout_exposure_cost: 18000, total_impact: 27000 }, totals_by_currency: money(18000), skus: codes.slice(0, 4).map((code, i) => ({ sku_id: code, sku_code: code, currency: "INR", unit_cost: 400 + i * 50, unit_price: 900 + i * 100, on_hand_units: 20 + i * 50, on_hand_source: i === 3 ? "fallback" : "inventory", safety_stock: 20, reorder_point: 30, holding_cost_annual: 2000 + i * 250, excess_holding_cost: 500, stockout_exposure_cost: 4000 + i * 500, total_impact: 6500 + i * 750 })) };
const roiLine = (key: string, label: string, tier: string, value: number | null, extra: object = {}) => ({ key, label, tier, value, unit: "currency", currency: value == null ? null : "INR", values_by_currency: value == null ? {} : { INR: value }, additive: true, basis: "Synthetic review fixture", evidence_count: value == null ? 0 : 2, details: value == null ? [] : [{ sku_code: "REVIEW-001", units: 60, value }], ...extra });
const roiLines = [roiLine("revenue_at_risk_open", "Revenue at risk on open orders", "opportunity", 18000), roiLine("working_capital_vs_baseline", "Working capital below baseline", "estimated_at_approval", 8000), roiLine("carrying_cost_implied", "Carrying cost implied", "estimated_at_approval", 230, { additive: false }), roiLine("realized_savings", "Realised savings", "observed", null)];
const roi = { industry: "fashion", window_days: 90, currency: "INR", currencies: ["INR"], lines: roiLines, adoption: { recommendations_accepted: 1, recommendations_open: 2 }, caveat: "Synthetic review fixture. Estimates are not savings until receipts and sales confirm them.", tiers: { opportunity: { label: "Opportunity on open recommendations", status: "estimate", lines: [roiLines[0]] }, estimated_at_approval: { label: "Estimated when you approved — not observed savings", status: "estimate", lines: [roiLines[1], roiLines[2]] }, observed: { label: "Observed outcomes", status: "not_measurable", lines: [roiLines[3]] } } };
const trends = { catalogue: { product_count: 2, sku_count: 5 }, period: { days: 28, start: "2026-09-29", end: "2026-10-26", previous_start: "2026-09-01" }, sales: { status: "available", current_units: 6040, previous_units: 5980, change_pct: 1, observations: 28, as_of: "2026-10-26", series: weekly.slice(-4).map((units, i) => ({ date: date(8 + i), units })), leaders: codes.slice(0, 3).map((code, i) => ({ sku_id: code, sku_code: code, product_name: "Review linen shirt", current_units: 900 - i * 200, previous_units: 850 - i * 150, change_pct: i === 2 ? null : 5.9 - i * 3 })) }, external: { status: "no_matches", as_of: null, items: [] } };
const alerts = [{ id: "review-alert-1", tenant_id: "review", industry: "fashion", sku_id: "REVIEW-001", rule_id: "review-rule", severity: "critical", status: "open", risk_score: 0.82, coverage_days: 3, p10_demand: null, p50_demand: 50, p90_demand: null, trend_score: null, drivers: [], title: "REVIEW-001 runs out before the next delivery", message: "Synthetic review fixture: 3 days of cover against a 14-day lead time.", fired_at: now, acknowledged_by: null, acknowledged_at: null, resolved_at: null }];
const rules = [{ id: "review-rule", rule_name: "Default stock cover", warn_coverage_days: 21, critical_coverage_days: 7, inventory_weight: 0.5, p90_weight: 0.3, trend_weight: 0.2, cooldown_minutes: 360 }];
```

Then in the adapter chain, **before** the existing `/decisions` line (order matters: specific paths first, and `/alerts/rules` before `/alerts`):

```ts
    if (/\/skus\/[^/]+$/.test(url)) data = skus.find((s) => url.endsWith(`/${s.id}`)) ?? skus[0];
    else if (/\/products\/[^/]+$/.test(url)) data = products.find((p) => url.endsWith(`/${p.id}`)) ?? products[0];
    else if (url.includes("/skus")) data = skus;
    else if (url.includes("/products")) data = products;
    else if (url.includes("/inventory/overview")) data = overview;
    else if (url.includes("/inventory/cost-analysis")) data = costAnalysis;
    else if (url.includes("/financial/impact")) data = financialImpact;
    else if (url.includes("/roi/summary")) data = roi;
    else if (url.includes("/trends/company/catalogue")) data = { items: [], total: 0, limit: 30, offset: 0 };
    else if (url.includes("/trends/company")) data = trends;
    else if (url.includes("/forecasts/generate")) data = { rows: forecast.rows.map((r) => ({ ...r, sku_id: "REVIEW-001", p10: Math.round(r.p10 / 10), p50: Math.round(r.p50 / 10), p90: Math.round(r.p90 / 10) })) };
    else if (url.includes("/alerts/rules")) data = rules;
    else if (url.includes("/decisions")) data = decisions;
```
Change the existing `if (url.includes("/decisions"))` to `else if` is not needed — delete that old line (replaced above), turn the next line (`/forecasts/latest`) into the first `else if` of the old chain, and change the old `/alerts` line to `else if (url.includes("/alerts")) data = alerts;`. `/inventory/coverage` keeps returning `coverage` (replace its inline object with the `coverage` const). The `/products` list must return an array (`productsApi.list` pages until a short page).

- [ ] **Step 3: Check in the browser**

Start the preview (`preview_start` `sanket-frontend`), open `http://localhost:5173/e2e/review.html?screen=ProductDetail&fixture=planning` and `…screen=SkuDetail&fixture=planning`.
Expected: "Review linen shirt" and "REVIEW-001" headings render (pages not yet migrated). The "Synthetic design review" label shows bottom-left. `screen=Inventory&fixture=planning` lists 5 SKUs.

- [ ] **Step 4: Commit**

```bash
git add e2e/planning-fixture.ts e2e/design-harness.tsx
git commit -m "test(e2e): review harness serves catalogue, stock, decision and ROI fixtures" -- e2e/planning-fixture.ts e2e/design-harness.tsx
```

---

### Task 3: Inventory onto the kit

Problems fixed: hand-built table and pill toggles; a raw `<select>` pair; the
error is a raw red block with no retry; status pills use raw red/blue classes
with no dark variants; select-all is page-local hand code.

**Files:**
- Modify: `frontend/src/pages/Inventory.tsx`
- Modify: `frontend/src/pages/Inventory.test.tsx`

**Interfaces:**
- Consumes: `PageHeader`, `Button`, `Input`, `Select`, `SegmentedControl`, `FilterBar`, `MetricTile` (`"recorded"`), `DataTable` (`expandedRow`, `selection.allLabel`), `ErrorState`, `LoadingState`.

- [ ] **Step 1: Update the tests first** (role changes, same strength)

In `Inventory.test.tsx`:
- Line 48: replace `expect(screen.getByText("260 SKUs · 520 stock positions"))…` with
  ```tsx
  const scope = screen.getByText("Stock in scope").closest("div.group") as HTMLElement;
  expect(within(scope).getByText("260")).toBeInTheDocument();
  expect(within(scope).getByText("Across 520 stock positions")).toBeInTheDocument();
  ```
- Line 176: replace with `expect(screen.queryByText("Across 520 stock positions")).not.toBeInTheDocument();`
- Line 77: `findByRole("radio", { name: "Overstock" })`.
- Lines 216–220 (dark-mode test) become:
  ```tsx
  expect(await screen.findByRole("button", { name: "Import stock" })).toHaveClass("btn-primary");
  expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByRole("radio", { name: "Overstock" }));
  expect(screen.getByRole("radio", { name: "Overstock" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "false");
  ```
  (`btn-primary` is the class that applies `var(--accent-fg)`; the test's intent — the themed foreground — is unchanged.)
- Add `within` to the testing-library import if missing.
- Append:
  ```tsx
  it("offers a retry when stock cannot be loaded instead of an empty position", async () => {
    api.overview.mockRejectedValueOnce(new Error("down"));
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Stock could not be loaded")).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Retry stock" })).toBeInTheDocument();
  });
  ```
  (Use the file's existing `api.overview` mock name; if the overview mock is a `mockResolvedValue` in `beforeEach`, `mockRejectedValueOnce` overrides the first call only.)

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/Inventory.test.tsx`
Expected: FAIL — no radio "Overstock", no "Across 520 stock positions", no "Retry stock".

- [ ] **Step 3: Implement** — keep every hook, mutation, `handleParse`, `handleImport`, `ImportModal` and both `ConfirmDialog`s unchanged. Delete `controls`, `toggleSelectSku`, `allPageIds`, `isAllSelected`, `toggleSelectAll`, and `const filtered = rows` (use `rows`).

Imports to add: `PageHeader`, `Button`, `Input`, `Select`, `SegmentedControl`, `FilterBar`, `MetricTile`, `DataTable` + `type Column`, `ErrorState`, `LoadingState`. Remove `PageLoader`, `Fragment`.

Status tone map (replaces the inline ternary in `StoreDetail`):
```ts
const STATUS_TONE: Record<string, string> = {
  critical: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  low: "bg-amber-500/10 text-amber-800 dark:text-amber-200",
  excess: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  healthy: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  unknown: "bg-surface-2 text-content-muted",
};
```
In `StoreDetail`: `className={clsx("whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", STATUS_TONE[status])}`; the degraded note uses `text-amber-800 dark:text-amber-200`; the action link row uses `text-accent`.

Columns (inside the component, after `toggle`):
```tsx
const columns: Column<(typeof rows)[number]>[] = [
  { key: "sku", header: "Product / SKU", rowHeader: true, priority: "primary", render: (row) => {
      const names = <span><span className="block font-medium text-content">{row.product_name}</span><span className="mt-1 block font-mono text-xs text-content-muted">{row.sku_code}</span></span>;
      if (location) return names;
      const open = expanded.has(row.sku_id);
      return <button type="button" aria-expanded={open} aria-controls={`stores-${row.sku_id}`} aria-label={`${open ? "Hide" : "Show"} stores for ${row.sku_code}`} onClick={() => toggle(row.sku_id)} className="focus-ring flex items-center gap-2 rounded text-left">{open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}{names}</button>;
    } },
  { key: "available", header: "Available", align: "right", render: (row) => <span className="font-mono">{fmt(row.levels.reduce((sum, l) => sum + l.available_units, 0))}</span> },
  { key: "arriving", header: "Arriving", align: "right", render: (row) => <span className="font-mono">{fmt(row.levels.reduce((sum, l) => sum + l.inbound_units, 0))}</span> },
  { key: "attention", header: "Store attention", render: (row) => <div className="space-y-1 text-xs">
      {row.needs > 0 && <p className="font-medium text-rose-700 dark:text-rose-300">{row.needs} {row.needs === 1 ? "store needs" : "stores need"} stock</p>}
      {row.excess > 0 && <p className="text-sky-700 dark:text-sky-300">{row.excess} {row.excess === 1 ? "store has" : "stores have"} overstock</p>}
      {row.unknown > 0 && <p className="text-content-muted">{row.unknown} {row.unknown === 1 ? "store needs" : "stores need"} data</p>}
      {!row.needs && !row.excess && !row.unknown && <p className="text-emerald-700 dark:text-emerald-300">Enough stock at {row.levels.length} {row.levels.length === 1 ? "store" : "stores"}</p>}
    </div> },
];
const activeFilters = (search ? 1 : 0) + (location ? 1 : 0) + (attention !== "all" ? 1 : 0);
const clearFilters = () => { setSearch(""); setLocation(""); setAttention("all"); setOffset(0); };
```
(No `sortValue`: the table is server-paginated, so sorting stays the server `Sort inventory` select.)

Loading: `if (isLoading) return <LoadingState variant="table" label="Loading stock" />;`

Return JSX:
```tsx
return <div className="space-y-6">
  <PageHeader eyebrow={<><Warehouse size={14} aria-hidden="true" /> Stock overview</>} title="Inventory"
    description="See what you have, where it is, and which stores need attention."
    actions={<>
      <Button variant="secondary" icon={<RefreshCw size={14} aria-hidden="true" />} disabled={isFetching} onClick={() => void refresh()}>Refresh</Button>
      <Button variant="secondary" onClick={() => void exportApi.inventoryCsv().catch(() => toast.error("Export failed"))}>Export CSV</Button>
      {!isTrulyEmpty && <Button icon={<Upload size={14} aria-hidden="true" />} onClick={() => setImportOpen(true)}>Import stock</Button>}
      <Button variant="danger" icon={<Trash2 size={14} aria-hidden="true" />} disabled={!data?.total_positions || isFetching} onClick={() => setConfirmDeleteAll(true)}>Clear stock</Button>
    </>} />
  {isError ? <div className="rounded-2xl border border-line bg-surface shadow-sm"><ErrorState title="Stock could not be loaded" message="An empty position has not been confirmed." retryLabel="Retry stock" onRetry={() => void refresh()} /></div>
    : isTrulyEmpty ? /* keep the existing "Build your stock picture" <section>, with `text-[var(--accent)]` → `text-accent` and the Import button given `focus-ring` */
    : <>
      <section className="grid gap-4 sm:grid-cols-3" aria-label="Stock totals for current search and location">
        <MetricTile label="Stock in scope" provenance="recorded" value={data ? fmt(data.total_skus) : null} unit="SKUs" hint={data ? `Across ${fmt(data.total_positions)} stock positions` : undefined} />
        <MetricTile label="Available units" provenance="recorded" value={data ? fmt(data.totals.available_units) : null} hint="After reservations" />
        <MetricTile label="Arriving units" provenance="recorded" value={data ? fmt(data.totals.inbound_units) : null} hint="Open inbound quantities" />
      </section>
      <section className="space-y-4" aria-label="Stock by SKU">
        <FilterBar label="Stock filters" activeCount={activeFilters} onClear={clearFilters}
          filters={<>
            <div className="w-64"><Input type="search" label="Search stock" icon={<Search size={15} aria-hidden="true" />} value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} placeholder="Product, SKU or store" /></div>
            <div className="w-48"><Select label="Location" value={location} onChange={(e) => { setLocation(e.target.value); setOffset(0); }} options={[{ value: "", label: "All locations" }, ...(data?.locations ?? []).map((name) => ({ value: name, label: name }))]} /></div>
            <SegmentedControl label="Attention" value={attention} onChange={(v) => { setAttention(v as InventoryAttention); setOffset(0); }}
              options={[{ value: "all", label: "All" }, { value: "needs", label: "Needs stock" }, { value: "excess", label: "Overstock" }, { value: "unknown", label: "Missing data" }]} />
          </>}
          actions={<div className="w-56"><Select label="Sort" aria-label="Sort inventory" value={sort} onChange={(e) => { setSort(e.target.value as InventorySort); setOffset(0); }}
            options={[{ value: "sku", label: "SKU" }, { value: "available_asc", label: "Available: low to high" }, { value: "available_desc", label: "Available: high to low" }, { value: "freshness", label: "Freshest update" }]} /></div>} />
        {assumed.length > 0 && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">Replenishment time assumed: {assumed.join(", ")} days for some SKUs on this page. Add supplier lead times for more precise warnings.</p>}
        {/* keep the period_average notice <p> unchanged */}
        {selectedSkuIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-sm">
            <span className="font-medium text-content">{selectedSkuIds.size} SKU position{selectedSkuIds.size !== 1 ? "s" : ""} selected</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelectedSkuIds(new Set())}>Deselect all</Button>
              <Button size="sm" variant="danger" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDeleteSelected(true)}>Delete Selected</Button>
            </div>
          </div>
        )}
        <DataTable data={rows} columns={columns} rowKey={(r) => r.sku_id} caption="Stock by SKU" empty="No SKUs match these filters."
          selection={{ selected: selectedSkuIds, onChange: setSelectedSkuIds, label: (r) => r.sku_code, allLabel: "Select all SKUs on page" }}
          expandedRow={(row) => (expanded.has(row.sku_id) || location) ? <div id={`stores-${row.sku_id}`} className="grid gap-3 bg-surface-2 p-3 xl:grid-cols-2">{row.levels.map((level) => <StoreDetail key={level.location} level={level} cov={row.cov?.locations.find((c) => c.location === level.location)} sku={row.cov} recommendation={data?.recommendations?.find((r) => r.sku_id === row.sku_id && r.location?.trim().toLowerCase() === level.location.trim().toLowerCase())?.headline} />)}</div> : null} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-xs text-content-muted">{(data?.total_skus ?? 0) > 0 ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, data!.total_skus)} of ${data!.total_skus} matching SKUs` : "0 matching SKUs"} · Filters apply across the full result set.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" aria-label="Previous page" disabled={offset === 0 || isFetching} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</Button>
            <Button size="sm" variant="secondary" aria-label="Next page" disabled={offset + PAGE_SIZE >= (data?.total_skus ?? 0) || isFetching} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
          </div>
        </div>
      </section>
    </>}
  {/* ImportModal and both ConfirmDialogs unchanged */}
</div>;
```
The "0 matching SKUs" count is an observed zero from the server, not inferred.

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/Inventory.test.tsx && npx tsc --noEmit`
Expected: PASS; tsc clean. If a test queries `getByRole("combobox", { name: "Location" })`, the kit `Select` label gives that name.

- [ ] **Step 5: Commit**

```bash
git add src/pages/Inventory.tsx src/pages/Inventory.test.tsx
git commit -m "feat(inventory): stock overview on the kit — filter bar, metric tiles, expandable data table" -- src/pages/Inventory.tsx src/pages/Inventory.test.tsx
```

---

### Task 4: Products onto the kit

Problems fixed: a checkbox nested inside the card/row `<button>` (invalid
nested interactive content; the click handler on a wrapper `div` is the only
way to tick it); icon-only grid/list toggles with no accessible names; status
pills and a borderless raw `<select>`; KPI blocks with no provenance; SKU counts
show 0 when the SKU list failed to load; the bulk bar pulses.

**Files:**
- Modify: `frontend/src/pages/Products.tsx`
- Modify: `frontend/src/pages/Products.test.tsx`

**Interfaces:**
- Consumes: `PageHeader` (`eyebrow`, `actions`), `Button`, `Input`, `Select`, `SegmentedControl`, `FilterBar`, `MetricTile`, `DataTable` (`selection`), `EmptyState`, `ErrorState`, `LoadingState`.

- [ ] **Step 1: Write the failing tests** — append to `Products.test.tsx`:

```tsx
it("switches views with a labelled control and keeps selection checkboxes outside the open-product control", async () => {
  show();
  await screen.findByText("Product 0");
  const views = screen.getByRole("radiogroup", { name: "Catalogue view" });
  fireEvent.click(within(views).getByRole("radio", { name: "List" }));
  const box = screen.getByRole("checkbox", { name: "Select Product 0" });
  expect(box.closest("button")).toBeNull();
  fireEvent.click(box);
  expect(screen.getByText(/1 of 160 product selected/)).toBeInTheDocument(); // existing copy pluralises on the selected count
  expect(screen.getByRole("checkbox", { name: "Select all products on page" })).toBeInTheDocument();
});

it("shows SKU counts as unavailable when the SKU list fails, not as zero", async () => {
  const skus = await import("@/api/skus");
  vi.spyOn(skus.skusApi, "listAll").mockRejectedValueOnce(new Error("down"));
  show();
  await screen.findByText("Product 0");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Catalogue view" })).getByRole("radio", { name: "List" }));
  expect(screen.getAllByText("—", { selector: "td *, td" }).length).toBeGreaterThan(0);
  expect(screen.getByText(/SKU counts are unavailable/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/Products.test.tsx`
Expected: FAIL — no radiogroup "Catalogue view".

- [ ] **Step 3: Implement** — keep every hook, query, mutation, filter/paging logic, `ImportModal`, `ProductCleanup` and both `ConfirmDialog`s unchanged.

SKU counts: read the SKU query's error state and return `null` per product when unknown:
```tsx
const { data: liveSkus, isError: skusFailed } = useQuery({ /* unchanged */ });
const skuCount = (id: string): number | null => (skusFailed || !liveSkus ? null : skuCountMap[id] ?? 0);
```
(`?? 0` is right only when the list loaded: a product absent from a loaded list has zero SKUs.)

`ProductCard` and `ProductRow` take `skuCount: number | null` instead of `skuCountMap`. Delete `ProductRow` (the list view becomes a `DataTable`). Rewrite `ProductCard` so the checkbox is a sibling of the open button, not a child:
```tsx
function ProductCard({ product, images, skuCount, isSelected, onToggleSelect, onOpen }: {
  product: Product; images: Record<string, string>; skuCount: number | null; isSelected: boolean; onToggleSelect: () => void; onOpen: () => void;
}) {
  const imgUrl = getProductImage(product.id, product.industry, images, [product.name, product.brand, product.category, product.subcategory].filter(Boolean).join(" "));
  const status = STATUS_CONFIG[product.status];
  return (
    <article className={clsx("group relative overflow-hidden rounded-2xl border bg-surface shadow-sm transition-colors duration-fast ease-standard", isSelected ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-line-strong")}>
      <button type="button" onClick={onOpen} className="focus-ring block w-full text-left" aria-label={`Open ${product.name}`}>
        <div className="relative h-44 overflow-hidden bg-surface-2">
          <img src={imgUrl} alt="" className="h-full w-full object-cover" />
          <span className={clsx("absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", status.cls)}>{status.icon} {status.label}</span>
        </div>
        <div className="p-4">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            {product.brand && <span className="t-label truncate">{product.brand}</span>}
            <span className="ml-auto shrink-0 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-content-muted">{product.category}</span>
          </div>
          <h3 className="t-card line-clamp-2">{product.name}</h3>
          {product.subcategory && <p className="mt-1 text-xs text-content-subtle">{product.subcategory}</p>}
          <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[11px] text-content-subtle">
            <span>{skuCount == null ? "SKUs —" : `${skuCount} SKU${skuCount === 1 ? "" : "s"}`}</span>
            <span>{fmtRelative(product.updated_at)}</span>
          </div>
        </div>
      </button>
      <label className="absolute right-2.5 top-2.5 grid h-7 w-7 cursor-pointer place-items-center rounded-md bg-surface shadow-sm">
        <input type="checkbox" checked={isSelected} onChange={onToggleSelect} aria-label={`Select ${product.name}`} className="focus-ring h-4 w-4 rounded border-line-strong accent-[var(--accent)]" />
      </label>
    </article>
  );
}
```
Remove the hover-only "View details" arrow (hover-only affordances are invisible on touch) and the `accent` prop. `STATUS_CONFIG` classes: the `pre_launch` entry keeps accent tokens; every other entry gets `bg-<colour>-500/10` plus `dark:text-<colour>-300` in place of `bg-<colour>-50 dark:bg-<colour>-900/20`.

List columns:
```tsx
const columns: Column<Product>[] = [
  { key: "name", header: "Product", rowHeader: true, priority: "primary", sortValue: (p) => p.name, render: (p) => (
      <span className="flex items-center gap-3">
        <img src={getProductImage(p.id, p.industry, images, [p.name, p.brand, p.category, p.subcategory].filter(Boolean).join(" "))} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-line object-cover" />
        <span className="min-w-0"><span className="block truncate font-medium text-content">{p.name}</span><span className="block truncate text-xs text-content-subtle">{[p.brand, p.category, p.subcategory].filter(Boolean).join(" · ")}</span></span>
      </span>) },
  { key: "status", header: "Status", sortValue: (p) => STATUS_CONFIG[p.status].label, render: (p) => <span className={clsx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", STATUS_CONFIG[p.status].cls)}>{STATUS_CONFIG[p.status].icon} {STATUS_CONFIG[p.status].label}</span> },
  { key: "skus", header: "SKUs", align: "right", sortValue: (p) => skuCount(p.id), render: (p) => skuCount(p.id) ?? "—" },
  { key: "updated", header: "Updated", align: "right", priority: "secondary", sortValue: (p) => p.updated_at, render: (p) => fmtRelative(p.updated_at) },
];
```
(Sorting is client-side over the visible page only, as the spec requires; the full list is already client-side.)

Loading and error: `if (isPending) return <LoadingState variant="table" label="Loading product catalogue" />;` and
`if (isError) return <div className="rounded-2xl border border-line bg-surface"><ErrorState title="The product catalogue could not be loaded." retryLabel="Retry catalogue" onRetry={() => void refetch()} /></div>;`
(the existing test matches `/catalogue could not be loaded/i` inside `role="alert"`; `ErrorState` renders `role="alert"`).

Return JSX (structure; keep `ProductCleanup` first):
```tsx
<div className="space-y-6" data-industry={industry}>
  <ProductCleanup skus={liveSkus || []} />
  <PageHeader eyebrow={<>{icon} {displayName}</>} title="Product Catalogue"
    description="All products in this industry. Each product groups one or more SKUs that carry pricing, lead time, and stock parameters for forecasting."
    actions={<>
      <Button variant="secondary" icon={<FileSpreadsheet size={14} aria-hidden="true" />} onClick={() => exportApi.productsCsv().catch(() => toast.error("Export failed"))}>Export CSV</Button>
      <Button variant="secondary" icon={<Upload size={14} aria-hidden="true" />} onClick={() => { setAddProductOpen(true); setModalTab("import"); }}>Import CSV</Button>
      <Button icon={<Plus size={14} aria-hidden="true" />} onClick={() => { setAddProductOpen(true); setModalTab("manual"); }}>New Product</Button>
      <Button variant="danger" icon={<Trash2 size={14} aria-hidden="true" />} disabled={products.length === 0} onClick={() => setConfirmDeleteAll(true)}>Delete All</Button>
    </>} />
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    <MetricTile label="Total products" provenance="recorded" value={products.length} hint="In this catalogue" icon={<Package size={16} aria-hidden="true" />} />
    <MetricTile label="Active" provenance="recorded" value={activeCount} hint="Status set to active" icon={<CheckCircle2 size={16} aria-hidden="true" />} />
    <MetricTile label="Categories" provenance="recorded" value={categories_count} hint={categories.slice(0, 2).join(", ") || undefined} icon={<Tag size={16} aria-hidden="true" />} />
    <MetricTile label="Pre-launch" provenance="recorded" value={prelaunchCount} hint="Status set to pre-launch" icon={<Star size={16} aria-hidden="true" />} />
  </div>
  <FilterBar label="Catalogue filters" activeCount={(query ? 1 : 0) + (filterStatus !== "all" ? 1 : 0) + (filterCategory !== "all" ? 1 : 0)}
    onClear={() => { setQuery(""); setFilterStatus("all"); setFilterCategory("all"); }}
    filters={<>
      <div className="w-64"><Input icon={<Search size={14} aria-hidden="true" />} label="Search products" placeholder="Search name, brand, category…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <div className="w-44"><Select label="Status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as FilterStatus)} options={statuses.map((s) => ({ value: s, label: s === "all" ? "All statuses" : STATUS_CONFIG[s].label }))} /></div>
      <div className="w-48"><Select label="Category" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} options={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]} /></div>
    </>}
    actions={<SegmentedControl label="Catalogue view" value={viewMode} onChange={setViewMode} options={[{ value: "grid", label: <span className="inline-flex items-center gap-1.5"><LayoutGrid size={14} aria-hidden="true" />Grid</span> }, { value: "list", label: <span className="inline-flex items-center gap-1.5"><List size={14} aria-hidden="true" />List</span> }]} />} />
  {skusFailed && <p role="status" className="text-xs text-content-subtle">SKU counts are unavailable because the SKU list could not be loaded.</p>}
  {selectedIds.size > 0 && (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-sm">
      <span className="font-medium text-content">{selectedIds.size} of {products.length} product{selectedIds.size !== 1 ? "s" : ""} selected</span>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>Deselect All</Button>
        <Button size="sm" variant="secondary" onClick={() => setSelectedIds(new Set(filtered.map((p) => p.id)))}>Select Filtered ({filtered.length})</Button>
        <Button size="sm" variant="danger" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDeleteSelected(true)}>Delete Selected ({selectedIds.size})</Button>
      </div>
    </div>
  )}
  {products.length === 0 ? <div className="rounded-2xl border border-line bg-surface"><EmptyState icon={<Package size={22} aria-hidden="true" />} title="Your Product Catalogue is Empty" description='Import a product catalog via CSV or click "New Product" to get started.' /></div>
   : filtered.length === 0 ? <div className="rounded-2xl border border-line bg-surface"><EmptyState icon={<Package size={22} aria-hidden="true" />} title="No products match your search" description="Try adjusting your filter or search term." /></div>
   : viewMode === "grid" ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{visible.map((p) => <ProductCard key={p.id} product={p} images={images} skuCount={skuCount(p.id)} isSelected={selectedIds.has(p.id)} onToggleSelect={() => toggleSelect(p.id)} onOpen={() => navigate(`/workspace/products/${p.id}`)} />)}</div>
   : <DataTable data={visible} columns={columns} rowKey={(p) => p.id} caption="Products" mobile="cards" onRowClick={(p) => navigate(`/workspace/products/${p.id}`)}
       selection={{ selected: selectedIds, onChange: setSelectedIds, label: (p) => p.name, allLabel: "Select all products on page" }} />}
  <p className="text-center text-xs text-content-subtle">Showing <strong className="text-content-muted">{visible.length}</strong> of <strong className="text-content-muted">{filtered.length}</strong> matching products</p>
  {/* keep the Product pages <nav> unchanged */}
  {/* ImportModal and both ConfirmDialogs unchanged */}
</div>
```
`EmptyState` props: check `components/ui/EmptyState.tsx` (`icon`, `title`, `description`, `action`) before use. Remove now-unused imports (`ChevronRight`, `Filter`, `Clock`, `XCircle` only if unused, `industryAccent`, `industryGradient`, `INDUSTRY_CATEGORY_HINTS` if unused). `tsc --noEmit` and lint flag leftovers.

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/Products.test.tsx && npx tsc --noEmit`
Expected: PASS (4 tests). The first existing test's `findAllByText("160")` now matches the "Total products" tile.

- [ ] **Step 5: Commit**

```bash
git add src/pages/Products.tsx src/pages/Products.test.tsx
git commit -m "feat(products): catalogue on the kit — labelled views, data table list, honest SKU counts" -- src/pages/Products.tsx src/pages/Products.test.tsx
```

---

### Task 5: SKUs onto the kit

Problems fixed: no loading or error state (a failed or pending request renders
"Your SKU Catalogue is Empty"); reads only the first 200 SKUs yet labels the
count "Total SKUs"; "Avg. Margin" averages unpriced SKUs as 0% margin; sorting
by price or margin places missing values as 0 instead of last; the same nested
checkbox-in-button defect as Products; pulsing dots.

**Files:**
- Modify: `frontend/src/pages/Skus.tsx`
- Create: `frontend/src/pages/Skus.test.tsx`

**Interfaces:**
- Consumes: `skusApi.listAll()`; the same kit components as Task 4.
- Produces: `export function averageMargin(skus: Sku[]): { value: number | null; priced: number }` from `src/utils/skuMetrics.ts` (a plain module so the page file exports only components — react-refresh lint).

- [ ] **Step 1: Write the failing tests** — create `Skus.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { Sku } from "@/types/api";
import { averageMargin } from "@/utils/skuMetrics";

const api = vi.hoisted(() => ({ listAll: vi.fn(), list: vi.fn(), deleteAll: vi.fn(), deleteMany: vi.fn(), bulkCreate: vi.fn() }));
vi.mock("@/api/skus", () => ({ skusApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { SkusPage } from "@/pages/Skus";

const sku = (over: Partial<Sku>): Sku => ({ id: "s1", tenant_id: "t", product_id: "p", industry: "fashion", sku_code: "TEE-M",
  external_id: null, gtin: null, description: "Tee", unit_cost: 40, unit_price: 100, currency: "INR", lead_time_days: 14, moq: 1,
  safety_stock: 10, reorder_point: 12, attributes: {}, is_active: true, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z", ...over });
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><SkusPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => vi.clearAllMocks());

it("averages margin over priced SKUs only", () => {
  expect(averageMargin([sku({}), sku({ id: "s2", unit_price: null })])).toEqual({ value: 60, priced: 1 });
  expect(averageMargin([sku({ unit_price: null })])).toEqual({ value: null, priced: 0 });
});

it("reads the whole catalogue and reports margin as unavailable when nothing is priced", async () => {
  api.listAll.mockResolvedValue(Array.from({ length: 250 }, (_, i) => sku({ id: `s${i}`, sku_code: `SKU-${i}`, unit_price: null })));
  show();
  const total = (await screen.findByText("Total SKUs")).closest("div.group") as HTMLElement;
  expect(within(total).getByText("250")).toBeInTheDocument();
  const margin = screen.getByText("Average margin").closest("div.group") as HTMLElement;
  expect(within(margin).getByText("—")).toBeInTheDocument();
  expect(within(margin).getByText("No SKU has both a price and a cost")).toBeInTheDocument();
  expect(api.list).not.toHaveBeenCalled();
});

it("reports a failed load instead of an empty catalogue", async () => {
  api.listAll.mockRejectedValue(new Error("down"));
  show();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByRole("button", { name: "Retry SKUs" })).toBeInTheDocument();
  expect(screen.queryByText("Your SKU Catalogue is Empty")).not.toBeInTheDocument();
});

it("lists SKUs in a selectable table with unpriced rows sorted last", async () => {
  api.listAll.mockResolvedValue([sku({ id: "a", sku_code: "A", unit_price: null }), sku({ id: "b", sku_code: "B", unit_price: 50 }), sku({ id: "c", sku_code: "C", unit_price: 90 })]);
  show();
  await screen.findByText("Total SKUs");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Catalogue view" })).getByRole("radio", { name: "List" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Sort SKUs" }), { target: { value: "unit_price" } });
  const codes = screen.getAllByRole("rowheader").map((c) => c.textContent);
  expect(codes.map((t) => t?.match(/^[ABC]/)?.[0])).toEqual(["C", "B", "A"]);
  expect(screen.getByRole("checkbox", { name: "Select A" }).closest("button")).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/Skus.test.tsx`
Expected: FAIL — `@/utils/skuMetrics` does not exist.

- [ ] **Step 3: Create `src/utils/skuMetrics.ts`**

```ts
import type { Sku } from "@/types/api";

/** Gross margin %, or null when price or cost is missing or price is zero. */
export function marginPct(s: Sku): number | null {
  const price = s.unit_price != null ? Number(s.unit_price) : null;
  const cost = s.unit_cost != null ? Number(s.unit_cost) : null;
  if (price == null || cost == null || price === 0) return null;
  return ((price - cost) / price) * 100;
}

/** Mean margin over SKUs that have one; unpriced SKUs are excluded, not counted as 0%. */
export function averageMargin(skus: Sku[]): { value: number | null; priced: number } {
  const margins = skus.map(marginPct).filter((m): m is number => m != null);
  return { value: margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : null, priced: margins.length };
}

/** Comparator that keeps nulls last regardless of direction. */
export const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) =>
  a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : (a - b) * dir;
```

- [ ] **Step 4: Implement `Skus.tsx`** — keep both mutations, `ImportModal` and both `ConfirmDialog`s unchanged. Delete the local `marginPct` (import from `@/utils/skuMetrics`) and `SkuRow`.

Query:
```tsx
const { data: liveSkus, isPending, isError, refetch } = useQuery({
  queryKey: ["skus", "list", "all"],
  queryFn: () => skusApi.listAll(),
  retry: 1,
});
```
Sort (replace the `price`/`margin` cases):
```ts
case "unit_price": return nullsLast(a.unit_price != null ? Number(a.unit_price) : null, b.unit_price != null ? Number(b.unit_price) : null, -1);
case "margin": return nullsLast(marginPct(a), marginPct(b), -1);
case "lead_time_days": return nullsLast(a.lead_time_days, b.lead_time_days, 1);
```
Metrics: `const margin = averageMargin(skus);` and delete `avgMargin`.

Loading/error (before the main return):
```tsx
if (isPending) return <LoadingState variant="table" label="Loading SKU catalogue" />;
if (isError) return <div className="rounded-2xl border border-line bg-surface"><ErrorState title="The SKU catalogue could not be loaded." message="This is not an empty catalogue." retryLabel="Retry SKUs" onRetry={() => void refetch()} /></div>;
```

`SkuCard`: same structural fix as `ProductCard` in Task 4 — an `<article>` holding an open `<button aria-label={`Open ${sku.sku_code}`}>` and a sibling checkbox `<label>` (`aria-label={`Select ${sku.sku_code}`}`). Inside the open button keep the image, code, description, price, margin and lead time; use `stockHealthLabel` unchanged; replace the pulsing active dot with a static `<span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />` plus the visible word "Active"/"Inactive". Health colours: `bg-<colour>-500/10 text-<colour>-700 dark:text-<colour>-300`.

List columns:
```tsx
const columns: Column<Sku>[] = [
  { key: "code", header: "SKU", rowHeader: true, priority: "primary", render: (s) => <span><span className="block font-mono text-xs font-medium text-content">{s.sku_code}</span><span className="block truncate text-xs text-content-subtle">{s.description ?? ""}</span></span> },
  { key: "price", header: fields.price, align: "right", render: (s) => (s.unit_price != null ? formatPrice(Number(s.unit_price), s.currency) : "—") },
  { key: "margin", header: "Margin", align: "right", render: (s) => { const m = marginPct(s); return m == null ? "—" : `${m.toFixed(1)}%`; } },
  { key: "lead", header: fields.lead, align: "right", render: (s) => <span className={leadToneClass(s.lead_time_days)}>{s.lead_time_days != null ? `${s.lead_time_days}d` : "—"}</span> },
  { key: "safety", header: fields.safety, align: "right", priority: "secondary", render: (s) => fmtNumber(s.safety_stock) },
  { key: "health", header: "Health", priority: "hidden-mobile", render: (s) => stockHealthLabel(s).label },
  { key: "updated", header: "Updated", align: "right", priority: "hidden-mobile", render: (s) => fmtRelative(s.updated_at) },
];
```
(No `sortValue`: the page's `Sort SKUs` select owns ordering, so two competing sort controls are avoided. `formatPrice` comes from `useFormattedCurrency()` at the top of `SkusPage`. Import `fmtRelative` from `@/utils/format` if not already.)

Return JSX mirrors Task 4: `PageHeader` with eyebrow `{icon} {displayName}`, title "SKU Catalogue", the existing description, actions Export CSV / Import CSV (secondary) and Delete All (danger). Then:
```tsx
<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
  <MetricTile label="Total SKUs" provenance="recorded" value={skus.length} hint={`${activeCount} active`} icon={<Package size={16} aria-hidden="true" />} />
  <MetricTile label="Active SKUs" provenance="recorded" value={activeCount} hint={`${skus.length - activeCount} inactive`} icon={<CheckCircle2 size={16} aria-hidden="true" />} />
  <MetricTile label="Long-lead SKUs" provenance="recorded" value={highLeadCount} hint="Lead time over 45 days" tone={highLeadCount > 0 ? "warning" : "default"} icon={<Clock size={16} aria-hidden="true" />} />
  <MetricTile label="Average margin" provenance="recorded" value={margin.value == null ? null : margin.value.toFixed(1)} unit="%"
    hint={`Across ${margin.priced} of ${skus.length} SKUs with a price and cost`} unavailableReason="No SKU has both a price and a cost" icon={<TrendingUp size={16} aria-hidden="true" />} />
</div>
<FilterBar label="SKU filters" activeCount={(query ? 1 : 0) + (filterStatus !== "all" ? 1 : 0)} onClear={() => { setQuery(""); setFilterStatus("all"); }}
  filters={<>
    <div className="w-64"><Input icon={<Search size={14} aria-hidden="true" />} label="Search SKUs" placeholder="Search code, name, external ID…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
    <SegmentedControl label="SKU status" value={filterStatus} onChange={setFilterStatus} options={[{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
    <div className="w-48"><Select label="Sort" aria-label="Sort SKUs" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} options={[{ value: "updated_at", label: "Recently updated" }, { value: "sku_code", label: "SKU code" }, { value: "unit_price", label: "Price, high to low" }, { value: "margin", label: "Margin, high to low" }, { value: "lead_time_days", label: "Lead time, short to long" }]} /></div>
  </>}
  actions={/* same SegmentedControl "Catalogue view" as Task 4 */} />
```
Bulk bar, empty states, grid/list switch and result count follow Task 4 (texts: "{n} of {total} SKUs selected", "Your SKU Catalogue is Empty" / "Import SKUs via CSV to get started.", "No SKUs match your search"; list = `<DataTable data={filtered} … caption="SKUs" mobile="cards" onRowClick={(s) => navigate(`/workspace/skus/${s.id}`)} selection={{ selected: selectedIds, onChange: setSelectedIds, label: (s) => s.sku_code, allLabel: "Select all SKUs" }} />`).

- [ ] **Step 5: Run tests, typecheck**

Run: `npx vitest run src/pages/Skus.test.tsx && npx tsc --noEmit`
Expected: PASS (4 tests); tsc clean.

- [ ] **Step 6: Commit**

```bash
git add src/pages/Skus.tsx src/pages/Skus.test.tsx src/utils/skuMetrics.ts
git commit -m "feat(skus): SKU catalogue on the kit — whole catalogue, honest margin, load and error states" -- src/pages/Skus.tsx src/pages/Skus.test.tsx src/utils/skuMetrics.ts
```

---

### Task 6: ProductDetail onto Sections and MetricTiles

Problems fixed: a failed product request spins forever (`isLoading || !product`
→ loader); a failed SKU list reads as "No SKUs yet"; the SKU list reads only
500 SKUs; unknown lead times colour as "short" (`?? 0` → green); "Avg. Lead
Time" hides a real 0-day average; the image-remove button has no accessible
name; stacked glass cards instead of Sections; pulsing "Active" dots.

**Files:**
- Modify: `frontend/src/pages/detail/ProductDetail.tsx`
- Create: `frontend/src/pages/detail/ProductDetail.test.tsx`

**Interfaces:**
- Consumes: `skusApi.listAll`, `marginPct` and `averageMargin` from `@/utils/skuMetrics`, `Section`, `MetricTile`, `DataTable`, `ErrorState`, `LoadingState`, `EmptyState`, `Button`.

- [ ] **Step 1: Write the failing tests** — create `ProductDetail.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const products = vi.hoisted(() => ({ get: vi.fn(), remove: vi.fn() }));
const skus = vi.hoisted(() => ({ listAll: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: products }));
vi.mock("@/api/skus", () => ({ skusApi: skus }));
import { ProductDetailPage } from "@/pages/detail/ProductDetail";

const product = { id: "p1", tenant_id: "t", industry: "fashion", external_id: null, name: "Linen shirt", brand: null, category: "Shirts",
  subcategory: null, status: "active", attributes: {}, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" };
const sku = (id: string, lead: number | null) => ({ id, tenant_id: "t", product_id: "p1", industry: "fashion", sku_code: id, external_id: null, gtin: null,
  description: null, unit_cost: null, unit_price: null, currency: "INR", lead_time_days: lead, moq: 1, safety_stock: null, reorder_point: null,
  attributes: {}, is_active: true, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" });
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={["/workspace/products/p1"]}><Routes><Route path="/workspace/products/:id" element={<ProductDetailPage />} /></Routes></MemoryRouter>
</QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); products.get.mockResolvedValue(product); });

it("reports a product that could not be loaded instead of loading forever", async () => {
  products.get.mockRejectedValue(new Error("down"));
  skus.listAll.mockResolvedValue([]);
  show();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByRole("button", { name: "Retry product" })).toBeInTheDocument();
});

it("says the SKU list is unavailable rather than that the product has none", async () => {
  skus.listAll.mockRejectedValue(new Error("down"));
  show();
  expect(await screen.findByText("Linen shirt")).toBeInTheDocument();
  expect(await screen.findByText("SKUs could not be loaded")).toBeInTheDocument();
  expect(screen.queryByText("No SKUs yet")).not.toBeInTheDocument();
});

it("lists this product's SKUs and leaves unknown lead time and margin unavailable", async () => {
  skus.listAll.mockResolvedValue([sku("A-1", null), { ...sku("OTHER", 9), product_id: "p2" }]);
  show();
  const table = await screen.findByRole("table", { name: "SKUs under this product" });
  expect(within(table).getByRole("rowheader", { name: /A-1/ })).toBeInTheDocument();
  expect(within(table).queryByText("OTHER")).not.toBeInTheDocument();
  const lead = screen.getByText("Average lead time").closest("div.group") as HTMLElement;
  expect(within(lead).getByText("—")).toBeInTheDocument();
  expect(within(lead).getByText("No SKU has a lead time")).toBeInTheDocument();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/detail/ProductDetail.test.tsx`
Expected: FAIL — no alert (loader spins); "No SKUs yet" shown; no table.

- [ ] **Step 3: Implement** — keep the product query, `remove` mutation, image store calls and `ConfirmDialog` unchanged.

```tsx
const { data: product, isLoading, isError, refetch } = useQuery({ /* unchanged key + fn */ });
const allSkusQuery = useQuery({ queryKey: ["skus", "list", "all"], queryFn: () => skusApi.listAll() });
```
(Shares the cache key with the SKUs page, Task 5.)

```tsx
if (isLoading) return <LoadingState variant="card" label="Loading product" />;
if (isError || !product) return <div className="rounded-2xl border border-line bg-surface"><ErrorState title="This product could not be loaded" retryLabel="Retry product" onRetry={() => void refetch()} /></div>;
const skus = (allSkusQuery.data ?? []).filter((s) => s.product_id === product.id);
const leads = skus.map((s) => s.lead_time_days).filter((d): d is number => d != null);
const avgLeadTime = leads.length ? leads.reduce((a, b) => a + b, 0) / leads.length : null;
const margin = averageMargin(skus);
const safety = skus.map((s) => s.safety_stock).filter((v): v is number => v != null);
const leadTone = (days: number | null) => days == null ? "default" : days > 45 ? "danger" : days > 25 ? "warning" : "success";
```
Delete `SkuMiniCard` and the old aggregate block.

Layout (replace the hero card, stats grid, SKU grid and attributes card):
```tsx
<div className="space-y-6">
  <div className="flex flex-wrap items-center justify-between gap-3">
    <Link to="/workspace/products" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content"><ArrowLeft size={14} aria-hidden="true" /> Back to Products</Link>
    <Button variant="danger" size="sm" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDelete(true)}>Delete</Button>
  </div>
  {/* ConfirmDialog unchanged */}
  <header className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-6 shadow-sm md:flex-row md:items-start">
    <div className="group relative h-36 w-36 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface-2">
      <img src={imgUrl} alt={product.name} className="h-full w-full object-cover" />
      <label className="focus-within:opacity-100 absolute inset-0 flex cursor-pointer flex-col items-center justify-center bg-black/60 p-2 text-center text-white opacity-0 transition-opacity duration-fast ease-standard group-hover:opacity-100">
        <Camera size={18} aria-hidden="true" className="mb-1" /><span className="text-[11px] font-medium">Change photo</span>
        <input type="file" accept="image/*" className="sr-only" onChange={/* unchanged handler */} />
      </label>
      {images[product.id] && <button type="button" aria-label="Remove photo" onClick={() => { removeImage(product.id); toast.success("Image removed"); }} className="focus-ring absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg bg-black/60 text-white hover:bg-rose-600"><Trash2 size={12} aria-hidden="true" /></button>}
    </div>
    <div className="min-w-0 flex-1">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-medium text-accent">{industryIcon} {displayName}
        <span className={clsx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", status.cls)}>{status.icon} {status.label}</span></p>
      {product.brand && <p className="t-label">{product.brand}</p>}
      <h1 className="t-page">{product.name}</h1>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-content-muted"><Tag size={12} aria-hidden="true" />{product.category}{product.subcategory && <><ChevronRight size={12} aria-hidden="true" />{product.subcategory}</>}</p>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-content-subtle">
        {product.external_id && <div><dt className="inline">External ID </dt><dd className="inline font-mono text-content-muted">{product.external_id}</dd></div>}
        <div><dt className="inline">Created </dt><dd className="inline text-content-muted">{fmtDate(product.created_at)}</dd></div>
        <div><dt className="inline">Updated </dt><dd className="inline text-content-muted">{fmtDate(product.updated_at)} · {fmtRelative(product.updated_at)}</dd></div>
      </dl>
    </div>
  </header>

  <Section title="SKUs under this product" description={allSkusQuery.isSuccess ? `${skus.length} SKU${skus.length === 1 ? "" : "s"}` : undefined}
    actions={<Button variant="secondary" size="sm" icon={<ExternalLink size={12} aria-hidden="true" />} onClick={() => navigate("/workspace/skus")}>View all SKUs</Button>}>
    {allSkusQuery.isPending ? <LoadingState variant="table" label="Loading SKUs" />
     : allSkusQuery.isError ? <ErrorState title="SKUs could not be loaded" message="This product may still have SKUs." retryLabel="Retry SKUs" onRetry={() => void allSkusQuery.refetch()} />
     : skus.length === 0 ? <EmptyState icon={<Package size={22} aria-hidden="true" />} title="No SKUs yet" description="Add SKUs to this product to enable forecasting and inventory tracking." />
     : <>
        <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricTile label="SKUs" provenance="recorded" value={skus.length} hint={`${skus.filter((s) => s.is_active).length} active`} icon={<Layers size={16} aria-hidden="true" />} />
          <MetricTile label="Average margin" provenance="recorded" value={margin.value == null ? null : margin.value.toFixed(1)} unit="%" hint={`${margin.priced} of ${skus.length} SKUs priced`} unavailableReason="No SKU has both a price and a cost" icon={<TrendingUp size={16} aria-hidden="true" />} />
          <MetricTile label="Average lead time" provenance="recorded" value={avgLeadTime == null ? null : Math.round(avgLeadTime)} unit="days" tone={leadTone(avgLeadTime)} hint={`${leads.length} of ${skus.length} SKUs have one`} unavailableReason="No SKU has a lead time" icon={<Clock size={16} aria-hidden="true" />} />
          <MetricTile label="Total safety stock" provenance="recorded" value={safety.length ? fmtNumber(safety.reduce((a, b) => a + b, 0)) : null} unit="units" hint={`${safety.length} of ${skus.length} SKUs set`} unavailableReason="No SKU has safety stock set" icon={<ShieldCheck size={16} aria-hidden="true" />} />
        </div>
        <DataTable data={skus} rowKey={(s) => s.id} caption="SKUs under this product" mobile="cards" onRowClick={(s) => navigate(`/workspace/skus/${s.id}`)}
          columns={[
            { key: "code", header: "SKU", rowHeader: true, priority: "primary", sortValue: (s) => s.sku_code, render: (s) => <span><span className="block font-mono text-xs font-medium text-content">{s.sku_code}</span>{s.description && <span className="block text-xs text-content-subtle">{s.description}</span>}</span> },
            { key: "status", header: "Status", render: (s) => (s.is_active ? "Active" : "Inactive") },
            { key: "price", header: "Price", align: "right", sortValue: (s) => s.unit_price, render: (s) => (s.unit_price != null ? formatPrice(Number(s.unit_price), s.currency) : "—") },
            { key: "margin", header: "Margin", align: "right", sortValue: (s) => marginPct(s), render: (s) => { const m = marginPct(s); return m == null ? "—" : `${m.toFixed(0)}%`; } },
            { key: "lead", header: "Lead time", align: "right", sortValue: (s) => s.lead_time_days, render: (s) => (s.lead_time_days != null ? `${s.lead_time_days}d` : "—") },
            { key: "safety", header: "Safety stock", align: "right", priority: "secondary", sortValue: (s) => s.safety_stock, render: (s) => fmtNumber(s.safety_stock) },
          ]} />
      </>}
  </Section>

  {Object.keys(product.attributes).length > 0 && (
    <Section title="Product attributes">
      <dl className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2 md:grid-cols-3">
        {Object.entries(product.attributes).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-line py-2 text-sm"><dt className="capitalize text-content-muted">{k.replace(/_/g, " ")}</dt><dd className="truncate text-right font-medium text-content">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></div>
        ))}
      </dl>
    </Section>
  )}
</div>
```
`fmtNumber(null)` already renders "—" (it is used that way today); confirm in `utils/format.ts`. `STATUS_CONFIG` gets the same `bg-<colour>-500/10 … dark:text-<colour>-300` classes as Task 4. Remove `industryAccent`, `industryGradient`, `PageLoader` and unused icons.

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/detail/ProductDetail.test.tsx && npx tsc --noEmit`
Expected: PASS (3 tests); tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/pages/detail/ProductDetail.tsx src/pages/detail/ProductDetail.test.tsx
git commit -m "feat(product-detail): sections, SKU data table, honest load errors and lead times" -- src/pages/detail/ProductDetail.tsx src/pages/detail/ProductDetail.test.tsx
```

---

### Task 7: SkuDetail onto the kit and the forecast chart contract

Problems fixed: a private `MetricTile` with no provenance; unknown lead time
reads "Short lead time" in green (`?? 0`); a bespoke chart with raw hex
(`#ef4444`, `#10b981`, `#94a3b8`, `#e2e8f0`, `rgba`), red/green P10/P90 lines
labelled "Conservative"/"Optimistic" instead of the model-interval contract;
an invented "+x% over horizon" (divides by `p50s[0] || 1`, so a zero start
becomes a percentage); an icon-only expand button with no name; horizon pills
with a gradient fill; the image-remove button has no name; a failed SKU load
spins forever.

**Files:**
- Modify: `frontend/src/pages/detail/SkuDetail.tsx`
- Create: `frontend/src/pages/detail/SkuDetail.test.tsx`

**Interfaces:**
- Consumes: `ForecastChart` (`rows`, `unitLabel`, `height`), `ChartFrame`, `ChartLegend`, kit `MetricTile`, `Section`, `SegmentedControl`, `ErrorState`, `LoadingState`, `marginPct` from `@/utils/skuMetrics`.

- [ ] **Step 1: Write the failing tests** — create `SkuDetail.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const skus = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), remove: vi.fn() }));
const forecasts = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("@/api/skus", () => ({ skusApi: skus }));
vi.mock("@/api/forecasts", () => ({ forecastsApi: forecasts }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { SkuDetailPage } from "@/pages/detail/SkuDetail";

const sku = { id: "s1", tenant_id: "t", product_id: "p", industry: "fashion", sku_code: "TEE-M", external_id: null, gtin: null, description: "Tee",
  unit_cost: 40, unit_price: 100, currency: "INR", lead_time_days: null, moq: 1, safety_stock: 10, reorder_point: 12, attributes: {}, is_active: true,
  created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={["/workspace/skus/s1"]}><Routes><Route path="/workspace/skus/:id" element={<SkuDetailPage />} /></Routes></MemoryRouter>
</QueryClientProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  skus.get.mockResolvedValue(sku);
  forecasts.generate.mockResolvedValue({ rows: [
    { sku_id: "s1", forecast_date: "2026-11-02", p10: 0, p50: 0, p90: 2 },
    { sku_id: "s1", forecast_date: "2026-11-09", p10: 3, p50: 5, p90: 8 },
  ] });
});

it("marks every key figure's provenance and leaves an unknown lead time neutral", async () => {
  show();
  const lead = (await screen.findByText("Lead time")).closest("div.group") as HTMLElement;
  expect(within(lead).getByText("—")).toBeInTheDocument();
  expect(within(lead).getByText("No lead time recorded")).toBeInTheDocument();
  expect(screen.queryByText("Short lead time")).not.toBeInTheDocument();
  expect(screen.getAllByText("Recorded").length).toBeGreaterThanOrEqual(6);
});

it("uses the model-interval chart contract and invents no growth percentage from a zero start", async () => {
  show();
  expect(await screen.findByText("80% model interval")).toBeInTheDocument();
  expect(screen.queryByText(/over horizon/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Optimistic|Conservative/)).not.toBeInTheDocument();
  expect(screen.getByRole("radiogroup", { name: "Forecast horizon" })).toBeInTheDocument();
});

it("reports a SKU that could not be loaded instead of loading forever", async () => {
  skus.get.mockRejectedValue(new Error("down"));
  show();
  expect(within(await screen.findByRole("alert")).getByRole("button", { name: "Retry SKU" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/detail/SkuDetail.test.tsx`
Expected: FAIL — "Short lead time" present; no "80% model interval"; loader spins on error.

- [ ] **Step 3: Implement** — keep `HORIZON_PRESETS`, the `sku` query, `toggle`, `remove`, `runForecast`, the auto-generate `useEffect`, the image store and `ConfirmDialog` unchanged (see "Flagged, not changed").

Delete the local `MetricTile` and `SkuForecastChart`, and the Recharts imports. Import kit `MetricTile`, `ForecastChart`, `ChartFrame`, `ChartLegend`, `Section`, `SegmentedControl`, `ErrorState`, `LoadingState`, `marginPct`.

```tsx
const { data: sku, isLoading, isError, refetch } = useQuery({ /* unchanged */ });
// …
if (isLoading) return <LoadingState variant="card" label="Loading SKU" />;
if (isError || !sku) return <div className="rounded-2xl border border-line bg-surface"><ErrorState title="This SKU could not be loaded" retryLabel="Retry SKU" onRetry={() => void refetch()} /></div>;
const margin = marginPct(sku);
const leadTone = sku.lead_time_days == null ? "default" : sku.lead_time_days > 45 ? "danger" : sku.lead_time_days > 25 ? "warning" : "success";
const leadHint = sku.lead_time_days == null ? undefined : sku.lead_time_days > 45 ? "Long lead time" : sku.lead_time_days > 25 ? "Moderate lead time" : "Short lead time";
const marginTone = margin == null ? "default" : margin >= 40 ? "success" : margin >= 20 ? "warning" : "danger";
```

Header: the same `<header>` pattern as Task 6 (image with labelled "Remove photo" button and `sr-only` file input, `h1.t-page font-mono` for `sku.sku_code`, description, a static Active/Inactive chip — no pulse — GTIN and external ID in a `<dl>`). The top row keeps "Back to SKUs", the Activate/Deactivate `Button` (`variant={sku.is_active ? "secondary" : "primary"}`) and Delete (`variant="danger"`).

Key figures:
```tsx
<Section title="Key figures" divider={false}>
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    <MetricTile label="Unit cost" provenance="recorded" value={sku.unit_cost == null ? null : formatPrice(sku.unit_cost, sku.currency)} hint={conversionNote(sku.currency) ?? `Currency: ${sku.currency}`} unavailableReason="No unit cost recorded" icon={<DollarSign size={16} aria-hidden="true" />} />
    <MetricTile label="Selling price" provenance="recorded" value={sku.unit_price == null ? null : formatPrice(sku.unit_price, sku.currency)} unavailableReason="No selling price recorded" icon={<Tag size={16} aria-hidden="true" />} />
    <MetricTile label="Gross margin" provenance="recorded" value={margin == null ? null : margin.toFixed(1)} unit="%" tone={marginTone} hint="(Price − cost) / price" unavailableReason="Needs a price and a cost" icon={<TrendingUp size={16} aria-hidden="true" />} />
    <MetricTile label="Lead time" provenance="recorded" value={sku.lead_time_days} unit="days" tone={leadTone} hint={leadHint} unavailableReason="No lead time recorded" icon={<Clock size={16} aria-hidden="true" />} />
    <MetricTile label="Min. order qty" provenance="recorded" value={fmtNumber(sku.moq)} hint="Per purchase order" icon={<Layers size={16} aria-hidden="true" />} />
    <MetricTile label="Safety stock" provenance="recorded" value={sku.safety_stock == null ? null : fmtNumber(sku.safety_stock)} unit="units" unavailableReason="Not set" icon={<ShieldCheck size={16} aria-hidden="true" />} />
    <MetricTile label="Reorder point" provenance="recorded" value={sku.reorder_point == null ? null : fmtNumber(sku.reorder_point)} unit="units" unavailableReason="Not set" icon={<RefreshCw size={16} aria-hidden="true" />} />
  </div>
</Section>
```
(The "Industry" tile is dropped: it repeats the workspace industry shown in the shell. Safety stock and reorder point lose their fixed good/warn tones, which judged values without comparing them to anything.) Check `formatPrice`'s signature accepts a number; it is called with `sku.unit_cost` today.

Forecast:
```tsx
<Section title="Demand forecast for this SKU" description="Latest forecast run for this SKU. The band is the model's 80% interval; its coverage has not been validated."
  actions={<>
    <SegmentedControl label="Forecast horizon" size="sm" value={String(horizon)} onChange={(v) => setHorizon(Number(v))}
      options={presets.map(({ label, weeks, recommended }) => ({ value: String(weeks), label: recommended ? `${label} · recommended` : label }))} />
    <Button size="sm" icon={<Play size={13} aria-hidden="true" />} loading={runForecast.isPending} onClick={() => runForecast.mutate()}>{runForecast.isPending ? "Generating…" : "Run Forecast"}</Button>
  </>}>
  <ChartFrame title="Expected demand" description="Units per week" height={260}
    state={runForecast.isPending && !forecastRows ? "loading" : forecastRows && forecastRows.length > 0 ? "ready" : "empty"}
    emptyTitle="No forecast yet" emptyReason="Choose a horizon and run a forecast to see this SKU's expected demand."
    legend={<ChartLegend items={[{ label: "Expected", color: "var(--chart-forecast)", style: "dashed" }, { label: "80% model interval", color: "var(--chart-forecast)", style: "band" }]} />}>
    {forecastRows && forecastRows.length > 0 && <ForecastChart rows={forecastRows} unitLabel="units / week" height={260} />}
  </ChartFrame>
</Section>
```
Check `ChartLegend`'s `items` shape and the `style` values it accepts in `components/charts/kit/ChartLegend.tsx` (Plan 2 used `"dashed"` and `"band"`). The tooltip's "80% model interval" label comes from `FORECAST_TOOLTIP_SERIES`; the legend shows the same words, which is what the test finds.

Attributes: the same `Section` + `<dl>` as Task 6, title "SKU attributes".

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/detail/SkuDetail.test.tsx src/components/charts && npx tsc --noEmit`
Expected: PASS; tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/pages/detail/SkuDetail.tsx src/pages/detail/SkuDetail.test.tsx
git commit -m "feat(sku-detail): kit metric tiles with provenance, forecast chart contract, honest lead time" -- src/pages/detail/SkuDetail.tsx src/pages/detail/SkuDetail.test.tsx
```

---

### Task 8: Decisions onto the kit

Problems fixed: KPI tiles go through the legacy `KPICard` with sentinel
strings ("Unavailable"); the status pills and sort `<select>` are hand-built;
the error banner is bespoke; an emoji toast icon (`ℹ️`); "Cover left" turns red
when the lead time is unknown (`lead_time_days ?? 0`); raw rose/amber banners
without consistent dark variants.

**Files:**
- Modify: `frontend/src/pages/Decisions.tsx`
- Modify: `frontend/src/pages/Decisions.test.tsx`

**Interfaces:**
- Consumes: `PageHeader`, `MetricTile`, `FilterBar`, `SegmentedControl`, `Select`, `ErrorState`, `Section`.

- [ ] **Step 1: Write the failing tests** — append inside the file's existing `describe`/top level (match its structure):

```tsx
it("states missing money as unavailable with its reason, never as zero", async () => {
  api.list.mockResolvedValue(listOf([decision()], { capital_committed: null }));
  renderPage();
  const tile = (await screen.findByText("Capital committed")).closest("div.group") as HTMLElement;
  expect(within(tile).getByText("—")).toBeInTheDocument();
  expect(within(tile).getByText(/Needs unit cost/)).toBeInTheDocument();
  expect(screen.queryByText("₹0")).not.toBeInTheDocument();
});

it("filters by status with a labelled radio group and retries a failed load by name", async () => {
  api.list.mockRejectedValueOnce(new Error("down")).mockResolvedValue(listOf([decision()]));
  renderPage();
  const alert = await screen.findByRole("alert");
  fireEvent.click(within(alert).getByRole("button", { name: "Retry decisions" }));
  expect(await screen.findByText("Raise a purchase order for 60 units")).toBeInTheDocument();
  const status = screen.getByRole("radiogroup", { name: "Decision status" });
  fireEvent.click(within(status).getByRole("radio", { name: "Accepted" }));
  await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: "accepted" })));
});

it("does not mark cover as short when the lead time is unknown", async () => {
  api.list.mockResolvedValue(listOf([decision({ inputs: { ...decision().inputs, lead_time_days: undefined as unknown as number, days_of_cover: 5 } })]));
  renderPage();
  const cover = await screen.findByText("5 days");
  expect(cover).not.toHaveClass("text-rose-600");
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/Decisions.test.tsx`
Expected: FAIL — "Capital committed" tile shows "Unavailable" via KPICard sentinel without "—"; no radiogroup; no "Retry decisions"; cover is rose.

- [ ] **Step 3: Implement** — keep every query, mutation, `visibleDecisions`, `valuationNote`, `DecisionRow` structure, `Working` and the AI/SupplierDraft panels unchanged except as listed.

- `refresh.onSuccess`: `if (res.reason) toast(res.reason, { duration: 6000 });` (no emoji icon).
- Replace `fmt` with `const money = (n: number | null | undefined) => (n == null ? null : formatPrice(n, currency, { compact: true }));`
- Header: `<PageHeader eyebrow={<><Target size={14} aria-hidden="true" /> Decision engine</>} title="What to order, and why" description="Forecasts turned into purchase decisions, sized against your lead times, service level and stock on hand." actions={<Button onClick={() => refresh.mutate()} loading={refresh.isPending} icon={<RefreshCw size={15} aria-hidden="true" />}>Recompute from latest forecast</Button>} />`
- Error: `{isError && <div className="rounded-2xl border border-line bg-surface"><ErrorState title="Decisions could not be loaded" message="This is not an empty queue." retryLabel="Retry decisions" onRetry={() => void refetch()} /></div>}`
- Skipped notice: same markup, classes `rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100`; link `focus-ring`.
- Network notes: `{notes.length > 0 && <Section title="Network setup needed" divider={false}><ul className="t-body list-disc pl-5">{notes.map((n) => <li key={n}>{n}</li>)}</ul><Link to="/workspace/settings?tab=network" className="focus-ring mt-2 inline-block rounded text-sm font-medium text-accent underline">Set up network in Settings</Link></Section>}`
- KPI strip:
```tsx
<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
  <MetricTile label="Orders to place" provenance="forecast" value={totals.purchase_orders} hint={`${totals.units_to_order.toLocaleString()} units`} icon={<Package size={16} aria-hidden="true" />} tone={totals.critical > 0 ? "danger" : "default"} />
  <MetricTile label="Capital committed" provenance="forecast" value={money(totals.capital_committed)} hint="If you accept every order" unavailableReason={`Needs unit cost — ${valuationNote}`} />
  <MetricTile label="Working capital vs. old policy" provenance="estimated" value={money(totals.working_capital_released_vs_baseline)} hint="Modeled difference versus buying P90 demand every week" unavailableReason="Needs unit cost for every order" tone="success" />
  <MetricTile label="Revenue at risk covered" provenance="estimated" value={money(totals.revenue_protected)} hint="Demand your stock cannot cover today" unavailableReason="Needs unit price for every order" tone={totals.revenue_protected != null && totals.revenue_protected > 0 ? "warning" : "default"} />
</div>
```
(The "(estimate)" label suffixes become the `estimated` provenance marker.)
- Toolbar:
```tsx
<FilterBar label="Decision filters"
  filters={<>
    <SegmentedControl label="Decision status" value={statusFilter} onChange={setStatusFilter} options={[{ value: "open", label: "Open" }, { value: "accepted", label: "Accepted" }, { value: "dismissed", label: "Dismissed" }]} />
    <div className="w-48"><Select label="Sort" aria-label="Sort decisions" size="sm" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} options={[{ value: "urgency", label: "Urgency" }, { value: "cover", label: "Cover left" }, { value: "value", label: "Revenue protected" }]} /></div>
  </>}
  actions={statusFilter === "open" && selected.size > 0 ? <Button size="sm" icon={<Check size={14} aria-hidden="true" />} loading={bulkAccept.isPending} onClick={() => bulkAccept.mutate(visibleDecisions.filter((d) => selected.has(d.id)))}>Accept selected ({selected.size})</Button> : undefined} />
```
- Route groups: `<Section key={group.key} title={`${group.source} → ${group.destination} · ${group.items.length} lines · ${group.units} units`} divider={false}>` around the group's rows (the test matches that exact heading text).
- `DecisionRow`: cover `<dd>`: `className={typeof d.inputs.lead_time_days === "number" && cover <= d.inputs.lead_time_days ? "font-semibold text-rose-600 dark:text-rose-400" : "font-semibold"}`; revenue and working-capital `<dd>`s add `dark:text-emerald-400`; capital locked adds `dark:text-amber-400`; checkbox and the show-working toggle add `focus-ring`; `aria-expanded={expanded}` on the toggle; `text-[var(--accent)]` → `text-accent`.
- Remove the `KPICard` and `PageLoader` imports if unused (keep `PageLoader` for the initial `isLoading` return, or replace it with `<LoadingState variant="card" label="Loading decisions" />`; the existing tests use `findBy`).

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/Decisions.test.tsx && npx tsc --noEmit`
Expected: PASS (all existing plus 3 new). The existing `closest("div.group")` + "Forecast" assertion holds: `MetricTile`'s root carries `group`.

- [ ] **Step 5: Commit**

```bash
git add src/pages/Decisions.tsx src/pages/Decisions.test.tsx
git commit -m "feat(decisions): queue on the kit — provenance tiles, status radios, named retry" -- src/pages/Decisions.tsx src/pages/Decisions.test.tsx
```

---

### Task 9: ShortageAlerts onto the kit

Problems fixed: the "Resolve" button is `bg-surface-2 text-white` — white text
on a near-white surface, unreadable in light mode; a failed alerts request
renders nothing (no error, and counts read 0); counts show 0 while loading;
severity icons pulse; `cyan`/gradient decoration; hand-built filter pills and
rules table; the page heading is not `PageHeader`.

**Files:**
- Modify: `frontend/src/pages/ShortageAlerts.tsx`
- Modify: `frontend/src/pages/ShortageAlerts.test.tsx`

**Interfaces:**
- Consumes: `PageHeader`, `MetricTile`, `FilterBar`, `SegmentedControl`, `DataTable`, `Section`, `ErrorState`, `LoadingState`, `EmptyState`, `Button`.

- [ ] **Step 1: Write the failing tests** — restructure `ShortageAlerts.test.tsx` so the mocks are controllable, keeping the existing test's assertions:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const alertsApi = vi.hoisted(() => ({ list: vi.fn(), listRules: vi.fn(), acknowledge: vi.fn(), resolve: vi.fn() }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/api/shortageAlerts", () => ({ shortageAlertsApi: alertsApi }));
vi.mock("@/api/decisions", () => ({ decisionsApi: { list: vi.fn().mockResolvedValue({ decisions: [] }) } }));
import { ShortageAlertsPage } from "./ShortageAlerts";

const alert = { id: "alert-1", title: "Low cover", message: "Review stock", severity: "warning", status: "open", risk_score: 0.7, coverage_days: null, trend_score: null, fired_at: "2026-10-27T00:00:00Z" };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><ShortageAlertsPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); alertsApi.list.mockResolvedValue([alert]); alertsApi.listRules.mockResolvedValue([]); });

it("offers an optional explanation while retaining the original risk and acknowledgment", async () => {
  show();
  await screen.findByText("Low cover");
  expect(screen.getByRole("complementary", { name: "AI summary" })).toBeInTheDocument();
  expect(screen.getByText("Risk: 70%")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Acknowledge" })).toBeInTheDocument();
});

it("reports a failed alerts load and leaves counts unavailable instead of zero", async () => {
  alertsApi.list.mockRejectedValue(new Error("down"));
  show();
  const failure = await screen.findByRole("alert");
  expect(within(failure).getByRole("button", { name: "Retry alerts" })).toBeInTheDocument();
  const critical = screen.getByText("Critical risks").closest("div.group") as HTMLElement;
  expect(within(critical).getByText("—")).toBeInTheDocument();
  expect(screen.queryByText("No stock risks need action")).not.toBeInTheDocument();
});

it("filters with labelled radio groups and resolves with a readable primary button", async () => {
  show();
  await screen.findByText("Low cover");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Severity" })).getByRole("radio", { name: "Critical" }));
  await waitFor(() => expect(alertsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ severity: "critical" })));
  expect(screen.getByRole("button", { name: "Resolve" })).not.toHaveClass("text-white");
});
```
(The last check guards the regression directly: the old Resolve button carried `text-white` on `bg-surface-2`.)

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/ShortageAlerts.test.tsx`
Expected: FAIL on the two new tests — no alert role; no radiogroup "Severity".

- [ ] **Step 3: Implement** — keep the three queries, both mutations, `riskDecisions`, `decisionFallbackActive`, `DecisionRiskRow`'s content and `AISummary` unchanged.

- Severity meta: drop `bg`/`border`/`glow`; keep `{ color, icon, label }` with `color` = `text-rose-600 dark:text-rose-400` / `text-amber-600 dark:text-amber-400` / `text-sky-600 dark:text-sky-400` and `label` "Critical" / "Warning" / "Info".
- Counts become nullable when their source has not loaded:
```ts
const counts = decisionFallbackActive
  ? { critical: …unchanged, warning: …unchanged, open: …unchanged }
  : alerts.data
    ? { critical: alerts.data.filter((a) => a.severity === "critical").length, warning: alerts.data.filter((a) => a.severity === "warning").length, open: alerts.data.filter((a) => a.status === "open").length }
    : { critical: null, warning: null, open: null };
const countSource = decisionFallbackActive ? "forecast" : "recorded";
const countReason = alerts.isError ? "Alerts could not be loaded" : "Loading alerts";
```
- Layout:
```tsx
<div className="space-y-6" data-industry={industry}>
  <PageHeader title="Stock risks" description="Items likely to run short before the next supplier delivery, with a direct path to the recommended order."
    actions={<Button variant="secondary" size="sm" icon={<FileSpreadsheet size={14} aria-hidden="true" />} onClick={() => exportApi.alertsCsv(industry ?? "").catch(() => toast.error("Export failed"))}>Export CSV</Button>} />
  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
    <MetricTile label="Critical risks" provenance={countSource} value={counts.critical} hint="Requires action now" tone={counts.critical ? "danger" : "default"} unavailableReason={countReason} icon={<AlertOctagon size={16} aria-hidden="true" />} />
    <MetricTile label="Warning signals" provenance={countSource} value={counts.warning} hint="Review this week" tone={counts.warning ? "warning" : "default"} unavailableReason={countReason} icon={<AlertTriangle size={16} aria-hidden="true" />} />
    <MetricTile label="Open alerts" provenance={countSource} value={counts.open} hint="Awaiting your review" unavailableReason={countReason} icon={<Info size={16} aria-hidden="true" />} />
  </div>
  <FilterBar label="Alert filters" activeCount={(statusFilter !== "open" ? 1 : 0) + (severityFilter !== "all" ? 1 : 0)} onClear={() => { setStatusFilter("open"); setSeverityFilter("all"); }}
    filters={<>
      <SegmentedControl label="Resolution status" value={statusFilter} onChange={setStatusFilter} options={[{ value: "all", label: "All" }, { value: "open", label: "Open" }, { value: "acknowledged", label: "Acknowledged" }, { value: "resolved", label: "Resolved" }]} />
      <SegmentedControl label="Severity" value={severityFilter} onChange={setSeverityFilter} options={[{ value: "all", label: "All" }, { value: "critical", label: "Critical" }, { value: "warning", label: "Warning" }, { value: "info", label: "Info" }]} />
    </>} />
  <div className="space-y-3">
    {alerts.isPending && <LoadingState variant="card" label="Loading stock risks" />}
    {alerts.isError && <div className="rounded-2xl border border-line bg-surface"><ErrorState title="Stock risks could not be loaded" message="This is not an all-clear." retryLabel="Retry alerts" onRetry={() => void alerts.refetch()} /></div>}
    {decisionFallbackActive && riskDecisions.map((decision) => <DecisionRiskRow key={decision.id} decision={decision} />)}
    {alerts.data && alerts.data.length === 0 && !decisionFallbackActive && !decisions.isPending && (
      <div className="rounded-2xl border border-line bg-surface"><EmptyState icon={<CheckCircle2 size={22} aria-hidden="true" />} title="No stock risks need action"
        description="Stock cover is currently ahead of supplier lead times. You can still inspect inventory coverage or review all purchase decisions."
        action={<div className="flex gap-2"><Link to="/workspace/inventory"><Button size="sm" variant="secondary">View inventory</Button></Link><Link to="/workspace/decisions"><Button size="sm">Review decisions</Button></Link></div>} /></div>
    )}
    {alerts.data?.map((a) => <AlertRow key={a.id} alert={a} onAck={() => ack.mutate(a.id)} onResolve={() => resolve.mutate(a.id)} />)}
  </div>
  {rules.data && rules.data.length > 0 && (
    <Section title={<span className="inline-flex items-center gap-2"><Settings size={16} aria-hidden="true" className="text-content-muted" />Alert thresholds</span>} description="The stock-cover rules currently used to surface risks.">
      <DataTable data={rules.data} rowKey={(r) => r.id} caption="Alert thresholds" density="compact" mobile="cards" columns={[
        { key: "scope", header: "Rule scope", rowHeader: true, priority: "primary", render: (r) => r.rule_name },
        { key: "warn", header: "Warn threshold", align: "right", render: (r) => `${Number(r.warn_coverage_days).toFixed(0)} days` },
        { key: "critical", header: "Critical threshold", align: "right", render: (r) => `${Number(r.critical_coverage_days).toFixed(0)} days` },
        { key: "inv", header: "Inventory weight", align: "right", render: (r) => `${(Number(r.inventory_weight) * 100).toFixed(0)}%` },
        { key: "p90", header: "P90 weight", align: "right", render: (r) => `${(Number(r.p90_weight) * 100).toFixed(0)}%` },
        { key: "trend", header: "Trend weight", align: "right", render: (r) => `${(Number(r.trend_weight) * 100).toFixed(0)}%` },
        { key: "cooldown", header: "Cooldown", align: "right", priority: "secondary", render: (r) => `${r.cooldown_minutes} min` },
      ]} />
    </Section>
  )}
</div>
```
- `AlertRow`:
```tsx
const AlertRow = ({ alert, onAck, onResolve }: RowProps) => {
  const meta = SEVERITY_META[alert.severity];
  const Icon = meta.icon;
  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 shadow-sm sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <div className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-2", meta.color)}><Icon size={18} aria-hidden="true" /></div>
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className={clsx("text-xs font-medium", meta.color)}>{meta.label}</span>
            <Badge variant={STATUS_VARIANT[alert.status]}>{alert.status}</Badge>
            <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-content-muted">Risk: {(alert.risk_score * 100).toFixed(0)}%</span>
            {alert.coverage_days !== null && <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-content-muted">{Number(alert.coverage_days).toFixed(1)}d cover</span>}
            {alert.trend_score !== null && <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-content-muted">Trend: {Number(alert.trend_score) >= 0 ? "+" : ""}{Number(alert.trend_score).toFixed(2)}</span>}
          </div>
          <h3 className="t-card">{alert.title}</h3>
          <p className="t-body mt-1">{alert.message}</p>
          <AISummary feature="alert_explanation" entityId={alert.id} contextKey={JSON.stringify(alert)} />
          <p className="mt-3 flex items-center gap-1.5 text-xs text-content-subtle"><Calendar size={12} aria-hidden="true" />Fired on {fmtDateTime(alert.fired_at)}</p>
        </div>
      </div>
      {(alert.status === "open" || alert.status === "acknowledged") && (
        <div className="flex shrink-0 gap-2 border-t border-line pt-3 sm:flex-col sm:border-0 sm:pt-0">
          {alert.status === "open" && <Button size="sm" variant="secondary" onClick={onAck}>Acknowledge</Button>}
          <Button size="sm" onClick={onResolve}>Resolve</Button>
        </div>
      )}
    </article>
  );
};
```
(Risk, cover and trend chips are values the alert record supplies; nothing new is computed.)
- `DecisionRiskRow`: `border-l-rose-500`/`border-l-amber-500` stay; the cover text becomes `text-rose-600 dark:text-rose-400` only when `decision.inputs.lead_time_days` is a number and `cover <= lead_time_days`, otherwise `text-content-muted`.
- Remove `animate-fade-in`, `stagger-*`, `tactile-press`, `card-hover-premium`, `tab-*` classes and the `RefreshCw` spinner card.

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/ShortageAlerts.test.tsx && npx tsc --noEmit`
Expected: PASS (3 tests); tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/pages/ShortageAlerts.tsx src/pages/ShortageAlerts.test.tsx
git commit -m "fix(alerts): readable resolve action, honest counts and load errors; stock risks on the kit" -- src/pages/ShortageAlerts.tsx src/pages/ShortageAlerts.test.tsx
```

---

### Task 10: FinancialImpact onto the kit — no inferred zeros

Problems fixed: `fmtTotal` renders a currency bucket that lacks the field as
`₹0` (`t[field] ?? 0`) — the inferred zero Plan 2 deferred here; failed queries
render "—" silently with no error or retry; `?? 0` / `?? sku.safety_stock`
fallbacks on fields the API types as always present; raw blue/orange/red/indigo
cells; "✓ Real" uses a text glyph as an icon; a raw `<select>`; legacy `KPICard`.

**Files:**
- Modify: `frontend/src/pages/FinancialImpact.tsx`
- Modify: `frontend/src/pages/FinancialImpact.test.tsx`

**Interfaces:**
- Consumes: `PageHeader`, `Select`, `MetricTile` (`"estimated"`), `Section`, `DataTable`, `ErrorState`, `LoadingState`.
- Produces: `export function totalText(total, currency, byCurrency, field, fmt): string | null` in `src/utils/currencyTotals.ts` (a plain module, react-refresh lint).

- [ ] **Step 1: Write the failing tests** — append inside the `describe`:

```tsx
it("leaves a currency's missing total unavailable instead of showing zero", async () => {
  api.impact.mockResolvedValue({ industry: "fashion", horizon_weeks: 12, currency: null,
    total_revenue_at_risk: null, total_excess_cost: null, net_impact: null,
    totals_by_currency: { INR: { revenue_at_risk: 2000 }, USD: { revenue_at_risk: 2000 } },
    by_sku: [row("INR"), row("USD")] });
  renderPage();
  const tile = (await screen.findByText("Excess inventory cost")).closest("div.group") as HTMLElement;
  expect(within(tile).getByText("—")).toBeInTheDocument();
  expect(within(tile).queryByText(/₹0|\$0/)).not.toBeInTheDocument();
  // Scoped to the tile: the cost section's recorded ₹0 totals and the rows' real 0 excess are observed zeros.
});

it("reports a failed exposure load with a named retry", async () => {
  api.impact.mockRejectedValue(new Error("down"));
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByRole("button", { name: "Retry exposure" })).toBeInTheDocument();
});
```
Add `within` to the testing-library import. Also append a unit test file `src/utils/currencyTotals.test.ts`:
```ts
import { expect, it } from "vitest";
import { totalText } from "@/utils/currencyTotals";
const fmt = (n: number, c: string | null) => `${c}:${n}`;
it("formats a single-currency total, joins per-currency totals, and never invents a zero", () => {
  expect(totalText(5, "INR", {}, "x", fmt)).toBe("INR:5");
  expect(totalText(null, null, { INR: { x: 1 }, USD: { x: 2 } }, "x", fmt)).toBe("INR:1 · USD:2");
  expect(totalText(null, null, { INR: { x: 1 }, USD: {} }, "x", fmt)).toBe("INR:1");
  expect(totalText(null, null, { INR: {} }, "x", fmt)).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/FinancialImpact.test.tsx src/utils/currencyTotals.test.ts`
Expected: FAIL — module missing; `₹0 · $0` rendered; no alert.

- [ ] **Step 3: Create `src/utils/currencyTotals.ts`**

```ts
export type ByCurrency = Record<string, Record<string, number>> | undefined;

/**
 * A total in its currency, or each currency's own total side by side — never a
 * cross-currency sum. A currency without this figure is left out, not shown as
 * zero; null means no currency has it.
 */
export function totalText(
  total: number | null | undefined,
  currency: string | null | undefined,
  byCurrency: ByCurrency,
  field: string,
  fmt: (n: number, currency: string | null) => string,
): string | null {
  if (total != null) return fmt(total, currency ?? null);
  const parts = Object.entries(byCurrency ?? {})
    .filter(([, t]) => typeof t[field] === "number")
    .map(([code, t]) => fmt(t[field], code));
  return parts.length ? parts.join(" · ") : null;
}
```

- [ ] **Step 4: Implement `FinancialImpact.tsx`**

```tsx
const impactQuery = useQuery({ queryKey: ["financial-impact", industry, horizon], queryFn: () => financialApi.impact(horizon) });
const costsQuery = useQuery({ queryKey: ["cost-analysis", industry], queryFn: () => financialApi.costAnalysis() });
const impact = impactQuery.data, costs = costsQuery.data;
const total = (t: number | null | undefined, c: string | null | undefined, by: ByCurrency, f: string) => totalText(t, c, by, f, fmt);
if (impactQuery.isLoading || costsQuery.isLoading) return <LoadingState variant="card" label="Loading financial impact" />;
```
Layout:
```tsx
<div className="space-y-6">
  <PageHeader eyebrow={<><DollarSign size={14} aria-hidden="true" /> Financial impact</>} title="Revenue at risk & inventory costs"
    description="Quantifies the financial exposure of current forecast uncertainty."
    actions={<div className="w-40"><Select label="Horizon" size="sm" value={String(horizon)} onChange={(e) => setHorizon(Number(e.target.value))} options={[4, 8, 12, 26].map((w) => ({ value: String(w), label: `${w} weeks` }))} /></div>} />
  {nEstimate > 0 && (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
      <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
      <div className="min-w-0 flex-1 text-amber-900 dark:text-amber-100">
        <p className="text-sm font-medium">{nEstimate} SKU{nEstimate !== 1 ? "s" : ""} using estimated stock</p>
        <p className="mt-0.5 text-xs">Holding costs for those rows are calculated from <code className="rounded bg-surface-2 px-1 font-mono">safety_stock × 2</code> — an estimate, not real warehouse data. Cost figures may be inaccurate.</p>
      </div>
      <Link to="/workspace/inventory" className="btn-secondary focus-ring inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"><Warehouse size={12} aria-hidden="true" />Fix in Inventory</Link>
    </div>
  )}
  {impactQuery.isError ? <div className="rounded-2xl border border-line bg-surface"><ErrorState title="Revenue at risk could not be loaded" message="This is not zero exposure." retryLabel="Retry exposure" onRetry={() => void impactQuery.refetch()} /></div> : (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <MetricTile label="Revenue at risk" provenance="estimated" value={total(impact?.total_revenue_at_risk, impact?.currency, impact?.totals_by_currency, "revenue_at_risk")} hint="P90 − P50 demand gap × unit price" unavailableReason="No priced forecast in this horizon" icon={<TrendingUp size={16} aria-hidden="true" />} tone="warning" />
      <MetricTile label="Excess inventory cost" provenance="estimated" value={total(impact?.total_excess_cost, impact?.currency, impact?.totals_by_currency, "excess_inventory_cost")} unavailableReason="Needs unit cost and stock" icon={<Package size={16} aria-hidden="true" />} />
      <MetricTile label="Total financial impact" provenance="estimated" value={total(impact?.net_impact, impact?.currency, impact?.totals_by_currency, "total_impact")} unavailableReason="Needs the two figures above" icon={<AlertTriangle size={16} aria-hidden="true" />} tone="danger" />
    </div>
  )}
  {costsQuery.isError ? <div className="rounded-2xl border border-line bg-surface"><ErrorState title="Inventory costs could not be loaded" retryLabel="Retry costs" onRetry={() => void costsQuery.refetch()} /></div> : costs && (
    <Section title="Holding vs. stockout exposure" description={`Annual cost estimate per SKU · first ${Math.min(20, costs.skus.length)} of ${costs.skus.length}`}>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricTile label="Annual holding cost" provenance="estimated" value={total(costs.totals.annual_holding_cost, costs.currency, costs.totals_by_currency, "holding_cost_annual")} unavailableReason="Needs unit cost and stock" />
        <MetricTile label="Stockout exposure" provenance="estimated" value={total(costs.totals.stockout_exposure_cost, costs.currency, costs.totals_by_currency, "stockout_exposure_cost")} unavailableReason="Needs unit price and forecast" />
        <MetricTile label="Combined impact" provenance="estimated" value={total(costs.totals.total_impact, costs.currency, costs.totals_by_currency, "total_impact")} unavailableReason="Needs the two figures beside it" tone="danger" />
      </div>
      <DataTable data={costs.skus.slice(0, 20)} rowKey={(s) => s.sku_id} caption="Holding and stockout cost by SKU" density="compact" mobile="cards" columns={[
        { key: "sku", header: "SKU", rowHeader: true, priority: "primary", render: (s) => <span className="font-mono text-xs">{s.sku_code}</span> },
        { key: "onhand", header: "On hand", align: "right", sortValue: (s) => s.on_hand_units, render: (s) => fmtCompact(s.on_hand_units) },
        { key: "source", header: "Source", render: (s) => s.on_hand_source === "fallback"
            ? <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200"><AlertTriangle size={10} aria-hidden="true" />Estimate</span>
            : <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200"><CheckCircle2 size={10} aria-hidden="true" />Recorded</span> },
        { key: "safety", header: "Safety stock", align: "right", priority: "secondary", render: (s) => fmtCompact(s.safety_stock) },
        { key: "holding", header: "Holding cost", align: "right", sortValue: (s) => s.holding_cost_annual, render: (s) => fmt(s.holding_cost_annual, s.currency) },
        { key: "excess", header: "Excess holding", align: "right", sortValue: (s) => s.excess_holding_cost, render: (s) => fmt(s.excess_holding_cost, s.currency) },
        { key: "stockout", header: "Stockout risk", align: "right", sortValue: (s) => s.stockout_exposure_cost, render: (s) => fmt(s.stockout_exposure_cost, s.currency) },
        { key: "total", header: "Total", align: "right", sortValue: (s) => s.total_impact, render: (s) => <span className="font-medium text-content">{fmt(s.total_impact, s.currency)}</span> },
      ]} />
    </Section>
  )}
  {impact && impact.by_sku.length > 0 && (
    <Section title="Revenue at risk by SKU" description="P90 − P50 demand gap × unit price">
      <DataTable data={impact.by_sku.slice(0, 20)} rowKey={(r) => r.sku_id} caption="Revenue at risk by SKU" density="compact" mobile="cards" columns={[
        { key: "sku", header: "SKU", rowHeader: true, priority: "primary", render: (r) => <span className="font-mono text-xs">{r.sku_code}</span> },
        { key: "p50", header: "P50 demand", align: "right", render: (r) => fmtCompact(r.p50_demand) },
        { key: "p90", header: "P90 demand", align: "right", render: (r) => fmtCompact(r.p90_demand) },
        { key: "price", header: "Unit price", align: "right", priority: "secondary", render: (r) => fmt(r.unit_price, r.currency) },
        { key: "risk", header: "Revenue at risk", align: "right", sortValue: (r) => r.revenue_at_risk, render: (r) => fmt(r.revenue_at_risk, r.currency) },
        { key: "excess", header: "Excess cost", align: "right", sortValue: (r) => r.excess_inventory_cost, render: (r) => fmt(r.excess_inventory_cost, r.currency) },
        { key: "net", header: "Net impact", align: "right", sortValue: (r) => r.total_impact, render: (r) => <span className="font-medium text-content">{fmt(r.total_impact, r.currency)}</span> },
      ]} />
    </Section>
  )}
</div>
```
Sorting is per-row in each row's own currency; for a mixed-currency table the sort orders raw amounts, which the column header does not claim to convert. Keep it only if `impact.currency` / `costs.currency` is non-null: pass `sortValue` only when the response has a single `currency` (wrap: `sortValue: single ? (r) => r.revenue_at_risk : undefined`, with `const single = impact.currency != null`). Remove `Card`, `KPICard`, `PageLoader` imports; import `CheckCircle2`.

- [ ] **Step 5: Run tests, typecheck**

Run: `npx vitest run src/pages/FinancialImpact.test.tsx src/utils/currencyTotals.test.ts && npx tsc --noEmit`
Expected: PASS (existing 2 + new 2, unit 1); the existing `"₹2K · $2K"` assertion still holds.

- [ ] **Step 6: Commit**

```bash
git add src/pages/FinancialImpact.tsx src/pages/FinancialImpact.test.tsx src/utils/currencyTotals.ts src/utils/currencyTotals.test.ts
git commit -m "fix(financial): no inferred zero per currency; exposure on the kit with load errors" -- src/pages/FinancialImpact.tsx src/pages/FinancialImpact.test.tsx src/utils/currencyTotals.ts src/utils/currencyTotals.test.ts
```

---

### Task 11: ROIDashboard onto the kit

Problems fixed: a failed summary spins forever (`isLoading || !data`); window
pills are hand-built with `var(--accent)` arbitrary classes and no group label;
ledger lines are buttons with no `aria-expanded`; the evidence table is
hand-built; the eyebrow uses raw `text-emerald-600`.

**Files:**
- Modify: `frontend/src/pages/ROIDashboard.tsx`
- Modify: `frontend/src/pages/ROIDashboard.test.tsx`

**Interfaces:**
- Consumes: `PageHeader`, `SegmentedControl`, `Section`, `DataTable`, `ErrorState`, `LoadingState`, `EmptyState`, `Badge`.

- [ ] **Step 1: Write the failing tests** — append inside the `describe` (reuse its `summary`, `line`, `renderPage`, `api`):

```tsx
it("reports a failed ledger load instead of loading forever", async () => {
  api.summary.mockRejectedValue(new Error("down"));
  renderPage();
  expect(within(await screen.findByRole("alert")).getByRole("button", { name: "Retry ledger" })).toBeInTheDocument();
});

it("changes the window with a labelled radio group and discloses evidence with aria-expanded", async () => {
  api.summary.mockResolvedValue(summary([line({ key: "working_capital_vs_baseline", label: "Working capital below baseline", value: 8000, values_by_currency: { INR: 8000 }, details: [{ sku_code: "A", units: 3 }] })]));
  renderPage();
  const toggle = (await screen.findByText("Working capital below baseline")).closest("button")!;
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("table", { name: "Evidence for Working capital below baseline" })).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Ledger window" })).getByRole("radio", { name: "30 days" }));
  await waitFor(() => expect(api.summary).toHaveBeenLastCalledWith(30));
});
```
Add `fireEvent`, `waitFor`, `within` to the import if missing. If `line()` does not accept `details`, pass it through its spread.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/ROIDashboard.test.tsx`
Expected: FAIL — loader spins; no `aria-expanded`; no radiogroup.

- [ ] **Step 3: Implement** — keep `renderValue`, `TIER_ORDER`, `STATUS_LABEL`, `ManagementReport` and the empty state's copy and link unchanged.

```tsx
const { data, isLoading, isError, refetch } = useQuery({ /* unchanged */ });
const header = <PageHeader eyebrow={<><Award size={14} aria-hidden="true" /> Return on investment</>} title="Value from your decisions"
  description="Estimates are labelled as estimates. Nothing here is money saved until supplier orders, receipts and sales confirm it."
  actions={<SegmentedControl label="Ledger window" size="sm" value={String(windowDays)} onChange={(v) => setWindowDays(Number(v))} options={WINDOWS.map((w) => ({ value: String(w), label: `${w} days` }))} />} />;
if (isLoading) return <div className="space-y-6">{header}<LoadingState variant="card" label="Loading ROI ledger" /></div>;
if (isError || !data) return <div className="space-y-6">{header}<div className="rounded-2xl border border-line bg-surface"><ErrorState title="The ROI ledger could not be loaded" retryLabel="Retry ledger" onRetry={() => void refetch()} /></div></div>;
```
`renderLine` (button gets `aria-expanded` only when it can expand; evidence uses `DataTable`):
```tsx
const renderLine = (line: RoiLine) => {
  const expanded = open === line.key;
  const hasDetails = line.details.length > 0;
  const keys = hasDetails ? Object.keys(line.details[0]) : [];
  return (
    <div key={line.key} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
      <button type="button" onClick={() => hasDetails && setOpen(expanded ? null : line.key)} disabled={!hasDetails}
        aria-expanded={hasDetails ? expanded : undefined} className="focus-ring flex w-full items-start gap-4 p-5 text-left disabled:cursor-default">
        <span className="mt-1 shrink-0 text-content-subtle" aria-hidden="true">{hasDetails ? (expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : <Info size={16} />}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="t-card">{line.label}</span>
            {line.evidence_count > 0 && <Badge variant="default">{line.evidence_count} record{line.evidence_count === 1 ? "" : "s"}</Badge>}
            {!line.additive && <Badge variant="warning">Derived — not additional</Badge>}
          </span>
          <span className="mt-1.5 block text-xs leading-relaxed text-content-subtle">{line.basis}</span>
        </span>
        <span className="t-kpi shrink-0 text-right">{renderValue(line)}</span>
      </button>
      {expanded && (
        <div className="border-t border-line bg-surface-2 px-5 py-4">
          <DataTable data={line.details.map((row, i) => ({ ...row, __i: String(i) }))} rowKey={(r) => r.__i} density="compact" caption={`Evidence for ${line.label}`}
            columns={keys.map((k) => ({ key: k, header: k.replace(/_/g, " "), render: (r: Record<string, unknown>) => <span className="font-mono text-xs">{r[k] === null || r[k] === undefined ? "—" : String(r[k])}</span> }))} />
        </div>
      )}
    </div>
  );
};
```
(The existing test reads `getByText("Realised savings").closest("button")` and its text "Not measurable yet" — both stay inside the button.) Tiers: `<Section key={key} title={<span className="inline-flex flex-wrap items-center gap-2">{tier.label}<Badge variant={tier.status === "measured" ? "success" : "default"}>{STATUS_LABEL[tier.status] ?? tier.status}</Badge></span>}><div className="space-y-3">{tier.lines.map(renderLine)}</div></Section>`. The caveat becomes `<p className="flex gap-3 rounded-2xl border border-dashed border-line p-4 text-sm text-content-muted"><Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />{data.caveat}</p>`. The empty state keeps `EmptyState` inside a bordered surface. Remove `Card`, `PageLoader` imports. Return `<div className="space-y-6">{header}<ManagementReport windowDays={windowDays} />…</div>`.

`DataTable`'s generic needs a row type: declare `type EvidenceRow = Record<string, unknown> & { __i: string };` and type the columns `Column<EvidenceRow>[]`.

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/ROIDashboard.test.tsx && npx tsc --noEmit`
Expected: PASS (existing 2 + new 2).

- [ ] **Step 5: Commit**

```bash
git add src/pages/ROIDashboard.tsx src/pages/ROIDashboard.test.tsx
git commit -m "feat(roi): ledger on the kit — window radios, disclosed evidence tables, load errors" -- src/pages/ROIDashboard.tsx src/pages/ROIDashboard.test.tsx
```

---

### Task 12: TrendAnalysis onto the kit

Problems fixed: the view switch is two `aria-pressed` buttons with a filled
accent; the sales figures are bespoke `<dl>` tiles with no provenance; the
leaders table is hand-built; loading and error are bespoke blocks; the header is
not `PageHeader`; a bespoke empty state with a `btn-primary` link.

**Files:**
- Modify: `frontend/src/pages/TrendAnalysis.tsx`
- Create: `frontend/src/pages/TrendAnalysisPage.test.tsx` (the existing `TrendAnalysis.test.tsx` tests `TrendScoreGauge` and stays untouched)

**Interfaces:**
- Consumes: `PageHeader`, `SegmentedControl`, `Section`, `MetricTile` (`"recorded"`; the change % is supplied by the API), `DataTable`, `ErrorState`, `LoadingState`, `EmptyState`.

- [ ] **Step 1: Write the failing tests** — create `TrendAnalysisPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const trends = vi.hoisted(() => ({ company: vi.fn(), catalogue: vi.fn(), companyRefresh: vi.fn() }));
vi.mock("@/api/trends", () => ({ trendsApi: trends }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { TrendAnalysisPage } from "@/pages/TrendAnalysis";

const data = { catalogue: { product_count: 2, sku_count: 3 }, period: { days: 28, start: "2026-09-29", end: "2026-10-26", previous_start: "2026-09-01" },
  sales: { status: "available", current_units: 120, previous_units: 0, change_pct: null, observations: 10, as_of: "2026-10-26",
    series: [{ date: "2026-10-19", units: 50 }, { date: "2026-10-26", units: 70 }],
    leaders: [{ sku_id: "a", sku_code: "TEE-M", product_name: "Tee", current_units: 70, previous_units: 0, change_pct: null }] },
  external: { status: "no_matches", as_of: null, items: [] } };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TrendAnalysisPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); trends.catalogue.mockResolvedValue({ items: [], total: 0, limit: 30, offset: 0 }); });

it("shows recorded sales with provenance and no invented change", async () => {
  trends.company.mockResolvedValue(data);
  show();
  const current = (await screen.findByText("Selected 28 days · units")).closest("div.group") as HTMLElement;
  expect(within(current).getByText("Recorded")).toBeInTheDocument();
  const change = screen.getByText("Change in sold units").closest("div.group") as HTMLElement;
  expect(within(change).getByText("—")).toBeInTheDocument();
  expect(within(change).getByText("A non-zero prior period is needed.")).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Top SKUs by units sold" })).toBeInTheDocument();
});

it("switches views with a labelled radio group", async () => {
  trends.company.mockResolvedValue(data);
  show();
  await screen.findByText("Company sales");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Trend views" })).getByRole("radio", { name: "Regional insights" }));
  expect(screen.getByText("State")).toBeInTheDocument();
});

it("reports a failed load with a retry", async () => {
  trends.company.mockRejectedValue(new Error("down"));
  show();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Company trends could not be loaded")).toBeInTheDocument();
  expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
});
```
(If `SearchableSelect` renders its label differently, query `getByRole("combobox", { name: "State" })` or `getByText("State")` — check `SearchableSelect.test.tsx` for the established query and use it.)

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/TrendAnalysisPage.test.tsx`
Expected: FAIL — no "Recorded" marker; no radiogroup.

- [ ] **Step 3: Implement** — keep `useDebounced`, `SalesChart` (it is already token-coloured and labelled; `figure` gets `rounded-2xl border border-line bg-surface p-4` instead of `bg-surface-2`), every query, the refresh mutation and the polling effect unchanged.

`CompanySales` becomes a `Section` (keep the heading text "Company sales"):
```tsx
<Section title="Company sales" description="Actual units from your uploaded sales history." divider={false}>
  {sales.status !== "available" ? <UnavailableState title={sales.status === "unmapped_geography" ? "Location mapping needed" : "No sales history for this selection"}
      reason={sales.status === "unmapped_geography" ? "Regional sales need an explicit state and district mapping on your locations. No geography is inferred from store names." : "Upload sales for your products and SKUs to compare units over time."}
      action={sales.status === "no_history" ? <Link to="/workspace/integrations" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-accent">Manage data imports <ArrowRight size={15} aria-hidden="true" /></Link> : undefined} />
   : <>
    <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
      <MetricTile label={`Selected ${period.days} days · units`} provenance="recorded" value={sales.current_units == null ? null : count(sales.current_units)} unavailableReason="No sales recorded in this period" />
      <MetricTile label={`Previous ${period.days} days · units`} provenance="recorded" value={sales.previous_units == null ? null : count(sales.previous_units)} unavailableReason="No sales recorded in the prior period" />
      <MetricTile label="Change in sold units" provenance="recorded" value={sales.change_pct == null ? null : changeLabel(sales.change_pct)} hint="Against the preceding equal period." unavailableReason="A non-zero prior period is needed." />
    </div>
    <p className="mt-4 text-xs leading-relaxed text-content-subtle">{/* unchanged period sentence */}</p>
    {sales.series.length > 0 && <SalesChart series={sales.series} />}
    {sales.leaders.length > 0 && <div className="mt-6"><DataTable data={sales.leaders} rowKey={(s) => s.sku_id} caption="Top SKUs by units sold" density="compact" mobile="cards" columns={[
      { key: "sku", header: "Product / SKU", rowHeader: true, priority: "primary", render: (s) => <span><span className="block font-medium text-content">{s.product_name}</span><span className="mt-1 block font-mono text-xs text-content-muted">{s.sku_code}</span></span> },
      { key: "units", header: "Units", align: "right", sortValue: (s) => s.current_units, render: (s) => count(s.current_units) },
      { key: "change", header: "Change", align: "right", sortValue: (s) => s.change_pct, render: (s) => changeLabel(s.change_pct) },
    ]} /></div>}
  </>}
</Section>
```
`ExternalInterest` becomes a `Section` titled "External market interest" with the same description; its two empty paragraphs become `UnavailableState`; items stay `<article>`s with `rounded-xl border border-line p-4`; the refresh button and `role="status"` notice stay.

Page:
```tsx
<div className="space-y-6" data-industry={industry}>
  <PageHeader eyebrow="Trends & insights" title="Understand demand for your products" description="See what your company is selling and which market signals match your catalogue."
    actions={<Button variant="secondary" size="sm" icon={<RefreshCw size={15} aria-hidden="true" />} loading={company.isFetching} onClick={() => { void company.refetch(); void products.refetch(); void skus.refetch(); }}>Refresh</Button>} />
  <SegmentedControl label="Trend views" value={tab} onChange={setTab} options={[
    { value: "company", label: <span className="inline-flex items-center gap-2"><BarChart2 size={15} aria-hidden="true" />Company trends</span> },
    { value: "regional", label: <span className="inline-flex items-center gap-2"><MapPin size={15} aria-hidden="true" />Regional insights</span> }]} />
  <div role="group" aria-label="Trend filters" className="relative z-10 grid grid-cols-1 gap-4 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-3">
    {/* the five SearchableSelects unchanged */}
    {(products.isError || skus.isError) && <p role="status" className="text-sm text-amber-700 dark:text-amber-300 sm:col-span-2 xl:col-span-3">Catalogue options could not be loaded. Try Refresh.</p>}
  </div>
  {company.isLoading ? <LoadingState variant="card" label="Loading company trends" />
   : company.isError ? <div className="rounded-2xl border border-line bg-surface"><ErrorState title="Company trends could not be loaded" message="Your catalogue and sales evidence are currently unavailable." onRetry={() => void company.refetch()} /></div>
   : company.data && (company.data.catalogue.sku_count === 0
      ? <div className="rounded-2xl border border-line bg-surface"><EmptyState icon={<Upload size={22} aria-hidden="true" />} title="Start with your company catalogue" description="Add your products and SKUs, then upload sales to see trends for your business."
          action={<Link to="/workspace/products" className="btn-primary focus-ring inline-flex items-center gap-2">Add products and SKUs <ArrowRight size={16} aria-hidden="true" /></Link>} /></div>
      : <>
        {/* unchanged catalogue-count line */}
        <CompanySales data={company.data} />
        <ExternalInterest data={company.data} district={tab === "regional" ? district : ""} onRefresh={() => refreshMarket.mutate()} refreshing={refreshMarket.isPending} notice={refreshNotice} />
      </>)}
</div>
```
(`ErrorState`'s default retry label is "Try again", matching the old button. A `SegmentedControl` fits: two mutually exclusive views of the same filters; the page does not swap whole panels the way `Tabs` would.) `SegmentedControl<V>` infers `V` from `value`; `tab` is `"company" | "regional"`, so `onChange={setTab}` typechecks. Remove `Card` and `clsx` if unused.

- [ ] **Step 4: Run tests, typecheck**

Run: `npx vitest run src/pages/TrendAnalysisPage.test.tsx src/pages/TrendAnalysis.test.tsx && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/TrendAnalysis.tsx src/pages/TrendAnalysisPage.test.tsx
git commit -m "feat(trends): company trends on the kit — view radios, recorded tiles, leaders data table" -- src/pages/TrendAnalysis.tsx src/pages/TrendAnalysisPage.test.tsx
```

---

### Task 13: Verify groups 3–4 in the browser and record captures

Covers spec §5 per-group verification.

**Files:**
- Create: `docs/audit/2026-10-29-premium-minimal-pass-2/` captures (`<screen>-<width>-<theme>.png`)
- Create: `docs/audit/2026-10-29-premium-minimal-pass-2/plan-3-verification.md`

- [ ] **Step 1: Full suite and static checks**

Run: `npx tsc --noEmit && npx vitest run && npm run lint && npm run build`
Expected: tsc clean; all tests pass (baseline 452 plus this plan's new tests, about 30); lint has no new errors versus `d961cb3` (compare `npm run lint 2>&1 | tail -3` on both); build succeeds — record the main chunk size and compare with Plan 2's figure in `plan-2-verification.md`.

- [ ] **Step 2: Static honesty sweep over touched files**

Run (from `frontend/`):
```bash
grep -nE "#[0-9a-fA-F]{3,6}\b|rgba\(|violet|purple|indigo|animate-pulse|animate-bounce|animate-fade-in|stagger-|tactile-press|card-hover-premium|KPICard|PageLoader" src/pages/Inventory.tsx src/pages/Products.tsx src/pages/Skus.tsx src/pages/detail/ProductDetail.tsx src/pages/detail/SkuDetail.tsx src/pages/Decisions.tsx src/pages/ShortageAlerts.tsx src/pages/FinancialImpact.tsx src/pages/ROIDashboard.tsx src/pages/TrendAnalysis.tsx
grep -nE "\?\? 0\b" src/pages/Inventory.tsx src/pages/Products.tsx src/pages/Skus.tsx src/pages/detail/ProductDetail.tsx src/pages/detail/SkuDetail.tsx src/pages/Decisions.tsx src/pages/ShortageAlerts.tsx src/pages/FinancialImpact.tsx src/pages/ROIDashboard.tsx src/pages/TrendAnalysis.tsx
```
Expected: the first grep prints nothing (a `PageLoader` kept deliberately in Decisions is acceptable only if Task 8 kept it — prefer none). Each `?? 0` left must be justified in the verification file (expected survivors: Products `skuCountMap[id] ?? 0` behind the loaded check; Inventory `(data?.total_skus ?? 0)` in pagination guards, which compare, not display).

- [ ] **Step 3: Harness captures**

With the preview server `sanket-frontend` running, for each `screen` in
`Inventory`, `Products`, `Skus`, `ProductDetail`, `SkuDetail`, `Decisions`,
`ShortageAlerts`, `FinancialImpact`, `ROIDashboard`, `TrendAnalysis`, open
`http://localhost:5173/e2e/review.html?screen=<screen>&fixture=planning` and
`…?screen=<screen>` (no fixture → every request 503s, the honest unavailable
path). At widths 390, 768, 1280 and 1672 and in light and dark, capture a
screenshot and evaluate `document.documentElement.scrollWidth <= innerWidth`.
Expected: `true` at every width. Without a fixture each screen shows its page
heading and a named retry (`Retry stock`, `Retry catalogue`, `Retry SKUs`,
`Retry product`, `Retry SKU`, `Retry decisions`, `Retry alerts`,
`Retry exposure`, `Retry ledger`, `Try again`), and no tile shows 0.

- [ ] **Step 4: Interaction checks** (in the same harness, fixture on)

- Inventory: expand REVIEW-001 → its two store cards render under the row; select all on page then deselect → the bulk bar appears and clears; Location filter → "Clear filters (1)" appears.
- Products/Skus: switch to List; sort a column header (aria-sort changes); tick a row checkbox — the row does not navigate; keyboard Tab from the checkbox reaches the next row.
- SkuDetail: tooltip on the chart reads Expected then "80% model interval"; the horizon radio group moves with arrow keys.
- ShortageAlerts: "Resolve" is readable in light mode (computed `color` is not white on a near-white background).
- FinancialImpact at 390px: both tables render as cards.

Record each result (pass/fail with the measured value) in `plan-3-verification.md`. Any failure: stop, use superpowers:systematic-debugging, fix in the owning task's file, re-run Step 1.

- [ ] **Step 5: Playwright design specs**

Run: `npx playwright test e2e/premium-minimal.spec.ts e2e/workspace-review-remediation.spec.ts`
Expected: PASS. `premium-minimal.spec.ts` overwrites tracked PNGs in older `docs/audit/*` directories when run — check `git status --short ../docs/audit` afterwards and restore any older-directory PNG this plan did not mean to change (`git checkout -- <path>` on those files only, after confirming the diff is only those PNGs). If a spec queries a role this plan changed (button → radio), update the query with the same name and assertion, and note it in the verification file.

- [ ] **Step 6: Commit**

```bash
git add ../docs/audit/2026-10-29-premium-minimal-pass-2
git commit -m "docs(audit): Plan 3 verification — catalog, stock and decisions groups" -- ../docs/audit/2026-10-29-premium-minimal-pass-2
```

**Not verified by this plan:** real CSV/Excel import of products, SKUs and stock
against a live backend; Export CSV downloads; delete-all and delete-selected
mutations against real data; the supplier-draft and AI explanation calls; the
`forecastsApi.generate` call SkuDetail makes on mount against a running ML
service.

---

## Flagged, not changed

- **SkuDetail runs a forecast on every visit.** `SkuDetailPage` calls
  `forecastsApi.generate({ horizon })` on mount and on every horizon change,
  and then keeps only this SKU's rows. `/forecasts/generate` forecasts the
  workspace, so each SKU page view can start a full run. Reading the latest
  persisted run (`forecastsApi.latest({ view: "skus", search: sku_code })`)
  would avoid that, but it changes product behaviour, so it is left for the
  user to decide. Record it in `plan-3-verification.md`.

## Carry-forwards into Plan 4

- `KPICard` callers left: the five industry dashboards; Plan 4 migrates them and deletes `KPICard` + `KPICard.test.tsx`.
- From Plan 2: hard-coded "Unavailable" industry cards; Pharma expiring tone compares null; `ForecastExplainer` rose/emerald P10/P90 cards; Hybrid "Industry scope" label alignment.
