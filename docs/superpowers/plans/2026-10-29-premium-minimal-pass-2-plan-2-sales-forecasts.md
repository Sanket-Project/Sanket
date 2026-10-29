# Premium Minimal Pass 2 — Plan 2: Sales and Forecasts groups onto the kit

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the Plan 1 carry-forwards that block screen work, then move
workflow group 1 (Sales: SalesAnalytics, ClientReports, LiveSales) and group 2
(Forecasts: Forecasts, AverageSalesProjection, HybridForecasts) onto the kit.

**Architecture:** Two small, backward-compatible kit extensions first
(`ErrorState.retryLabel`, `Column.rowHeader`), then `ForecastChart` adopts the
shared tooltip. Each screen task replaces hand-built tables, selects, toggles,
loaders, tooltips and KPI cards with kit components while keeping every
control's accessible name. Where a kit control changes a control's *role*
(toggle buttons → `SegmentedControl` radios), the test query changes from
`button` to `radio` with the same name and the same assertion strength.

**Tech Stack:** React 18, TypeScript 5.6, Vite 5, Tailwind 3.4, Recharts 2.13,
TanStack Query 5, Vitest 2 + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-29-premium-minimal-pass-2-design.md`
(§3 rows 1–2, §4, §5). Plan 1: `docs/superpowers/plans/2026-10-29-premium-minimal-pass-2-plan-1-kit.md`.

**Scope split.** The spec's seven groups are delivered as three plans so each
plan is written against current code: Plan 2 (this: carry-forwards + groups
1–2), Plan 3 (groups 3–4: catalog/stock, decisions — includes the
`FinancialImpact.tsx` `?? 0` inferred-zero fix), Plan 4 (groups 5–7: data,
admin, entry/industry — includes the hard-coded "Unavailable" industry cards
and the Pharma expiring-tone null comparison).

## Global Constraints

- No backend, API-contract, schema, auth, tenancy or industry-scope changes. `src/api/*` is consumed as is.
- No new runtime dependency.
- Icons import only from `@/components/ui/icons`. No inline `<svg>` icons, no emoji used as icons.
- Missing data renders as unavailable ("—" plus a reason), never as 0. Observed zeros render as 0.
- No delta, trend arrow or percentage unless the API supplies it or it is computed from two real values with a nonzero base.
- Palette: tokens only. No raw hex, no `rgba(...)` literals, no `violet`/`purple` classes in touched files.
- Every existing control keeps its accessible name. Destructive actions stay behind `ConfirmDialog`.
- No hardcoded demonstration data in production code.
- Motion: 140ms feedback (`duration-fast`), 200ms disclosures (`duration-base`); no decorative `animate-pulse`/`animate-bounce` in touched files (loading skeletons excepted).
- Every commit ends with: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Commit with explicit pathspecs (`git commit -m … -- <paths>`): the index holds unrelated staged backend work.
- Run commands from `frontend/`. Single test: `npx vitest run <path>`. Full suite: `npx vitest run`. Typecheck: `npx tsc --noEmit`.
- Baseline (end of Plan 1, `0cfd014`): `tsc` clean; Vitest 95 files / 431 tests passing.

---

### Task 1: Kit touch-ups — ErrorState retry label, table row headers, DESIGN.md KPICard row

Pages name their retry buttons ("Retry reports", "Retry sales"), and tests
query those names; `ErrorState` hard-codes "Try again". The Forecasts location
table is tested by `rowheader`; `Table` renders only `<td>`. DESIGN.md still
says the `KPICard` bridge uses `subtitle` as the reason (carry-forward 1).

**Files:**
- Modify: `frontend/src/components/ui/StateViews.tsx` (ErrorState)
- Modify: `frontend/src/components/ui/Table.tsx` (Column + cell render)
- Modify: `frontend/DESIGN.md:71`
- Test: `frontend/src/components/ui/StateViews.test.tsx`, `frontend/src/components/ui/Table.test.tsx`

**Interfaces:**
- Produces: `ErrorState({ title?, message?, onRetry?, retryLabel?: string })` (default `"Try again"`).
- Produces: `Column<T>.rowHeader?: boolean` — cell renders as `<th scope="row">`.

- [ ] **Step 1: Write the failing tests**

Append to `StateViews.test.tsx`:

```tsx
it("names the retry button when a label is given", () => {
  const onRetry = vi.fn();
  render(<ErrorState title="Sales unavailable" onRetry={onRetry} retryLabel="Retry sales" />);
  fireEvent.click(screen.getByRole("button", { name: "Retry sales" }));
  expect(onRetry).toHaveBeenCalledOnce();
});
```

Append to `Table.test.tsx`:

```tsx
it("renders a rowHeader column as a row header cell", () => {
  render(<Table data={[{ id: "a", name: "Alwal", n: 3 }]} rowKey={(r) => r.id} caption="Locations"
    columns={[{ key: "name", header: "Location", rowHeader: true, render: (r) => r.name }, { key: "n", header: "Units", render: (r) => r.n }]} />);
  expect(screen.getByRole("rowheader", { name: "Alwal" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "3" })).toBeInTheDocument();
});
```

(Use the imports each file already has; add `fireEvent`/`vi` to the import lines if missing.)

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/components/ui/StateViews.test.tsx src/components/ui/Table.test.tsx`
Expected: FAIL — no button named "Retry sales"; no rowheader "Alwal".

- [ ] **Step 3: Implement**

`StateViews.tsx` — ErrorState signature and button:

```tsx
export const ErrorState = ({ title = "Couldn't load this", message, onRetry, retryLabel = "Try again" }: {
  title?: string; message?: ReactNode; onRetry?: () => void; retryLabel?: string;
}) => (
```
and the button text `{retryLabel}` instead of `Try again`.

`Table.tsx` — add to `Column<T>`:

```ts
  /** Render this column's cells as `<th scope="row">` (the row's name for screen readers). */
  rowHeader?: boolean;
```
In the desktop body cell render, replace the `<td …>` for a column with:

```tsx
const Cell = c.rowHeader ? "th" : "td";
// …
<Cell key={c.key} scope={c.rowHeader ? "row" : undefined} className={clsx(/* existing td classes */, c.rowHeader && "font-normal")}>{c.render(row)}</Cell>
```
Keep the existing class list exactly; only the element and `scope` change.

- [ ] **Step 4: Fix DESIGN.md line 71**

Replace the `KPICard` sentence with: "`KPICard` (`components/charts/KPICard`) is a legacy adapter: it takes an optional `provenance` (default recorded) and an explicit `unavailableReason`; the legacy sentinel values "Unavailable" / "—" map to the unavailable state, and `subtitle` stays a hint." Also add one row to the Components table: "| A retry inside an error | `ErrorState` | Pass `retryLabel` when the page names what is retried. |"

- [ ] **Step 5: Run tests, typecheck**

Run: `npx vitest run src/components/ui && npx tsc --noEmit`
Expected: PASS, tsc clean.

- [ ] **Step 6: Commit**

```bash
git add src/components/ui/StateViews.tsx src/components/ui/StateViews.test.tsx src/components/ui/Table.tsx src/components/ui/Table.test.tsx DESIGN.md
git commit -m "feat(ui): ErrorState retry label, Table row headers; fix KPICard doc row" -- src/components/ui/StateViews.tsx src/components/ui/StateViews.test.tsx src/components/ui/Table.tsx src/components/ui/Table.test.tsx DESIGN.md
```

---

### Task 2: ForecastChart adopts ChartTooltip and the kit axis props (carry-forward 6)

`ForecastChart` has its own tooltip and hides the band from the tooltip payload
(`tooltipType="none"`). Move it onto `ChartTooltip` with the band as one
`kind: "range"` series, so actual → expected → range order comes from the kit.

**Files:**
- Modify: `frontend/src/components/charts/ForecastChart.tsx`
- Test: `frontend/src/components/charts/ForecastChart.test.tsx`

**Interfaces:**
- Consumes: `ChartTooltip`, `TooltipSeries`, `AXIS_PROPS`, `GRID_PROPS` from `@/components/charts/kit`.
- Produces: `export const FORECAST_TOOLTIP_SERIES: TooltipSeries[]` from `ForecastChart.tsx`.

- [ ] **Step 1: Write the failing test**

Append to `ForecastChart.test.tsx`:

```tsx
import { render as rtlRender, screen as rtlScreen } from "@testing-library/react";
import { ChartTooltip } from "@/components/charts/kit";
import { FORECAST_TOOLTIP_SERIES } from "@/components/charts/ForecastChart";

it("tooltip lists actual, expected, then the model interval as one range", () => {
  rtlRender(<ChartTooltip active label="2026-10-26" series={FORECAST_TOOLTIP_SERIES}
    payload={[{ dataKey: "band", value: [5, 15] }, { dataKey: "p50", value: 10 }, { dataKey: "actual", value: 9 }]} />);
  const items = rtlScreen.getAllByRole("listitem").map((li) => li.textContent);
  expect(items).toEqual(["Actual9", "Expected10", "80% model interval5–15"]);
});
```
(If the file already imports `render`/`screen`, reuse them instead of the aliases.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/components/charts/ForecastChart.test.tsx`
Expected: FAIL — `FORECAST_TOOLTIP_SERIES` is not exported.

- [ ] **Step 3: Implement**

In `ForecastChart.tsx`: delete `ForecastTooltip` and the `fmtNumber`-only tooltip markup; add

```tsx
import { AXIS_PROPS, ChartTooltip, GRID_PROPS, type TooltipSeries } from "@/components/charts/kit";

export const FORECAST_TOOLTIP_SERIES: TooltipSeries[] = [
  { key: "actual", label: "Actual", kind: "actual" },
  { key: "p50", label: "Expected", kind: "expected" },
  { key: "band", label: "80% model interval", kind: "range" },
];
```
Replace the grid/axes/tooltip:

```tsx
<CartesianGrid {...GRID_PROPS} />
<XAxis dataKey="date" {...AXIS_PROPS} tickFormatter={(date) => format(parseISO(date), "MMM d")} minTickGap={28} />
<YAxis {...AXIS_PROPS} width={44} tickFormatter={(value) => fmtNumber(value)} domain={[/* keep existing domain fns */]} />
<Tooltip content={<ChartTooltip series={FORECAST_TOOLTIP_SERIES} labelFormatter={(d) => format(parseISO(d), "MMM d, yyyy")} unit={unitLabel} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
```
Remove `tooltipType="none"` from the band `<Area>` so the band reaches the payload. Keep every `Line`/`Area`/`ReferenceLine` prop otherwise unchanged.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/components/charts`
Expected: PASS (all 7 existing ForecastChart tests + the new one).

- [ ] **Step 5: Commit**

```bash
git commit -m "refactor(charts): ForecastChart uses the shared ChartTooltip and axis props" -- src/components/charts/ForecastChart.tsx src/components/charts/ForecastChart.test.tsx
```

---

### Task 3: SalesAnalytics onto the kit (group 1; carry-forward 2)

Problems fixed: with every source unavailable the page shows a bare card with
no heading (carry-forward 2); the delete button floats via `.sales-overview > button`;
granularity is an ad-hoc toggle group; three raw selects; local tooltip styling;
a hand-built history table and ranking list; local `Retry`/`EmptyState`.

Kept: the `.sales-summary-grid` hero (pass-1 design, asserted by
`e2e/sales-analytics-design.spec.ts`), all copy the tests assert, the
`BranchSales` location comparison, the calendar comparisons disclosure.

Not added: a per-bucket transaction count. `SalesTimeseriesPoint` has no
transaction field (`src/api/salesAnalytics.ts:33-40`), so the tooltip shows
the recorded sales and items only.

**Files:**
- Modify: `frontend/src/pages/SalesAnalytics.tsx` (full replacement below)
- Modify: `frontend/src/pages/SalesAnalytics.test.tsx` (two new tests; one query role change)
- Modify: `frontend/e2e/sales-analytics-design.spec.ts:68-69`
- Modify: `frontend/src/styles/index.css:458` (delete `.sales-overview > button { float: right; }`)

**Interfaces:**
- Consumes: `ErrorState.retryLabel`, `Table`/`Column` (Task 1), `ChartFrame`, `ChartTooltip`, `AXIS_PROPS`, `GRID_PROPS`, `PageHeader`, `FilterBar`, `Select`, `SegmentedControl`, `Section`, `MetricTile`, `LoadingState`.

- [ ] **Step 1: Write the failing tests**

Append inside the `describe` in `SalesAnalytics.test.tsx`:

```tsx
  it("keeps the page heading when every sales source is unavailable", async () => {
    reports.mockRejectedValue(new Error("offline"));
    renderPage();
    expect(await screen.findByRole("button", { name: "Retry reports" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Your sales, at a glance" })).toBeInTheDocument();
  });

  it("offers chart grouping as a single-choice control", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: "Chart grouping" });
    expect(within(group).getByRole("radio", { name: "Monthly" })).toHaveAttribute("aria-checked", "true");
  });
```

In the existing test "honors the full selected history…" change
`screen.getByRole("button", { name: "Daily" })` to `screen.getByRole("radio", { name: "Daily" })`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/pages/SalesAnalytics.test.tsx`
Expected: FAIL — no h1 in the reports-error branch; no radiogroup "Chart grouping"; no radio "Daily".

- [ ] **Step 3: Replace `src/pages/SalesAnalytics.tsx`**

```tsx
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { Activity } from "@/components/ui/icons";
import { salesAnalyticsApi, type SalesBucket, type SalesTimeseriesPoint, type TopProductPeriod, type TopProductRow } from "@/api/salesAnalytics";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { FilterBar } from "@/components/ui/FilterBar";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Section } from "@/components/ui/Section";
import { MetricTile } from "@/components/ui/MetricTile";
import { Table, type Column } from "@/components/ui/Table";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { ChartFrame, ChartTooltip, AXIS_PROPS, GRID_PROPS } from "@/components/charts/kit";
import { BranchSales } from "@/components/charts/BranchSales";
import { LiveIndicator } from "@/components/realtime/LiveIndicator";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtNumber } from "@/utils/format";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { apiClient } from "@/api/client";
import { ClientReports, type ClientReportData } from "@/components/dashboard/ClientReports";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage } from "@/utils/errors";

type Granularity = "day" | "week" | "month";
type DateRange = "30" | "90" | "365";
const dateLabel = (date: string) => format(parseISO(date), "d MMM yyyy");
const GROUPING: { value: Granularity; label: string }[] = [{ value: "day", label: "Daily" }, { value: "week", label: "Weekly" }, { value: "month", label: "Monthly" }];
const RANGES = [{ value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "365", label: "Last 12 months" }];
const TOP_PERIODS = [{ value: "today", label: "Today" }, { value: "week", label: "This week" }, { value: "month", label: "This month" }, { value: "year", label: "This year" }, { value: "all", label: "All time" }];
const connectSource = <Link to="/workspace/integrations" className="focus-ring rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-content">Connect a sales source</Link>;

export const SalesAnalyticsPage = () => {
  const industry = useWorkspaceIndustry();
  const { subscribe } = useWebSocket();
  const cache = useQueryClient();
  const role = useAuthStore(state => state.role);
  const canDelete = role === "owner" || role === "admin";
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deletion = useMutation({ mutationFn: salesAnalyticsApi.deleteAll, onSuccess: async () => {
    setConfirmDelete(false);
    await Promise.all(["client-reports", "sales-summary", "sales-timeseries", "sales-top-products", "sales-branches"].map(key => cache.invalidateQueries({ queryKey: [key] })));
  }});
  const { formatPrice } = useFormattedCurrency();
  const [granularity, setGranularity] = useState<Granularity>("month");
  const [dateRange, setDateRange] = useState<DateRange>("365");
  const [topPeriod, setTopPeriod] = useState<TopProductPeriod>("year");
  const [metric, setMetric] = useState<"revenue" | "units">("revenue");
  const reports = useQuery({
    queryKey: ["client-reports", industry],
    queryFn: async () => (await apiClient.get<{ status: string; report: ClientReportData | null }>("/analytics/sales/client-reports")).data,
  });
  const transactionsEnabled = reports.isSuccess && !reports.data?.report;
  const summaryQuery = useQuery({ queryKey: ["sales-summary", industry], queryFn: () => salesAnalyticsApi.summary(), enabled: transactionsEnabled, refetchInterval: 60_000 });
  const seriesQuery = useQuery({ queryKey: ["sales-timeseries", industry, granularity, dateRange], queryFn: () => salesAnalyticsApi.timeseries(granularity, Number(dateRange)), enabled: transactionsEnabled, refetchInterval: 60_000 });
  const topQuery = useQuery({ queryKey: ["sales-top-products", industry, topPeriod], queryFn: () => salesAnalyticsApi.topProducts(topPeriod, 10), enabled: transactionsEnabled, refetchInterval: 60_000 });
  const branchesQuery = useQuery({ queryKey: ["sales-branches", industry, dateRange, granularity], queryFn: () => salesAnalyticsApi.branches(Number(dateRange), granularity), enabled: transactionsEnabled, refetchInterval: 60_000 });

  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = subscribe(event => {
      if (event.type !== "sale.created" || (event.industry && event.industry !== industry)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        for (const key of ["sales-summary", "sales-timeseries", "sales-top-products", "sales-branches"]) {
          void cache.invalidateQueries({ queryKey: [key, industry] });
        }
      }, 500);
    });
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, [subscribe, cache, industry]);

  const series = seriesQuery.data;
  const chartData = useMemo(() => (series?.series ?? []).map(point => ({ bucket: point.bucket, revenue: point.gross_revenue, units: point.units_sold })), [series]);
  const observed = (series?.series ?? []).filter(point => point.units_sold != null);
  const mixed = (series?.currencies.length ?? 0) > 1;
  const chartMetric = mixed ? "units" : metric;
  const period = series?.series.length ? `${dateLabel(series.series[0].bucket)} – ${dateLabel(summaryQuery.data?.as_of ?? new Date().toISOString())}` : "Selected date range";
  const periodUnits = observed.reduce((sum, point) => sum + (point.units_sold ?? 0), 0);
  const periodRevenue = observed.reduce((sum, point) => sum + (point.gross_revenue ?? 0), 0);
  const periodMoney = mixed ? series?.currencies.map(currency => {
    const amount = observed.reduce((sum, point) => sum + (point.revenue_by_currency?.[currency] ?? 0), 0);
    return formatPrice(amount, currency);
  }).join(" · ") : formatPrice(periodRevenue, series?.currency);
  const month = summaryQuery.data?.month;
  const completed = series?.current_bucket ? series.series.filter(point => point.bucket < series.current_bucket!).slice(-2) : [];
  const [earlier, latest] = completed;
  const before = chartMetric === "revenue" ? earlier?.gross_revenue : earlier?.units_sold;
  const after = chartMetric === "revenue" ? latest?.gross_revenue : latest?.units_sold;
  const trend = before != null && after != null && before > 0
    ? `${chartMetric === "revenue" ? "Sales" : "Items sold"} ${after === before ? "stayed the same" : `${after > before ? "rose" : "fell"} ${(Math.abs(after - before) / before * 100).toFixed(1)}%`} in ${format(parseISO(latest.bucket), granularity === "month" ? "MMM yyyy" : "'the period starting' d MMM yyyy")} compared with ${format(parseISO(earlier.bucket), granularity === "month" ? "MMM yyyy" : "d MMM yyyy")}.`
    : null;
  const money = (value: number) => chartMetric === "revenue" ? formatPrice(value, series?.currency) : fmtNumber(value);

  const historyColumns: Column<SalesTimeseriesPoint>[] = [
    { key: "bucket", header: "Period starting", rowHeader: true, render: p => dateLabel(p.bucket) },
    { key: "units", header: "Items sold", align: "right", render: p => p.units_sold == null ? "No records" : fmtNumber(p.units_sold) },
    { key: "sales", header: "Sales", align: "right", render: p => p.units_sold == null ? "No records" : p.gross_revenue == null ? Object.entries(p.revenue_by_currency ?? {}).map(([code, amount]) => formatPrice(amount, code)).join(" · ") || "Unavailable" : formatPrice(p.gross_revenue, series?.currency) },
  ];
  const productColumns: Column<TopProductRow & { rank: number }>[] = [
    { key: "rank", header: "#", width: "3rem", render: p => <span className="text-content-subtle">{String(p.rank).padStart(2, "0")}</span> },
    { key: "name", header: "Product", priority: "primary", sortValue: p => p.product_name, render: p => <><p className="break-words font-medium text-content">{p.product_name}</p><p className="mt-0.5 break-all text-xs text-content-muted">Product code: {p.sku_code}</p></> },
    { key: "units", header: "Items sold", align: "right", priority: "secondary", sortValue: p => p.units_sold, render: p => fmtNumber(p.units_sold) },
    { key: "sales", header: "Sales", align: "right", sortValue: p => p.gross_revenue, render: p => <>{formatPrice(p.gross_revenue, p.currency)}{p.returns > 0 && <span className="block text-xs text-content-muted">{fmtNumber(p.returns)} returned</span>}</> },
  ];

  const header = <PageHeader eyebrow={<><Activity size={15} aria-hidden="true" /> Sales analytics</>} title="Your sales, at a glance"
    description="How much you sold. What sold best. Where it happened."
    actions={canDelete && <Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete all sales</Button>} />;
  const deleteDialog = canDelete && <ConfirmDialog open={confirmDelete} onClose={() => { setConfirmDelete(false); deletion.reset(); }} title="Delete all sales?" confirmLabel="Confirm delete all sales" loading={deletion.isPending} onConfirm={() => deletion.mutate()} message={<><p>This permanently deletes sales history, related returns and imported reports for {industry}. Products and inventory are kept.</p>{deletion.isError && <p role="alert" className="mt-3 text-sm text-red-700">{getErrorMessage(deletion.error, "Sales could not be deleted. Please try again.")}</p>}</>} />;
  const page = (body: ReactNode) => <section aria-label="Sales performance overview" className="sales-overview space-y-6">{header}{deleteDialog}{body}</section>;

  if (reports.isLoading) return page(<LoadingState variant="card" label="Loading sales" />);
  if (reports.isError) return page(<ErrorState title="Client reports unavailable" message="We couldn't load these numbers. Try again." retryLabel="Retry reports" onRetry={() => void reports.refetch()} />);
  if (reports.data?.report) return <div className="space-y-4">{canDelete && <div className="flex justify-end"><Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete all sales</Button></div>}{deleteDialog}<ClientReports report={reports.data.report} /></div>;
  if (summaryQuery.isLoading) return page(<LoadingState variant="card" label="Loading sales" />);
  if (summaryQuery.isError || !summaryQuery.data) return page(<ErrorState title="Sales unavailable" message="We couldn't load these numbers. Try again." retryLabel="Retry sales" onRetry={() => void summaryQuery.refetch()} />);
  const summary = summaryQuery.data;

  return page(<>
    <FilterBar label="Sales filters" filters={<>
      <Select label="Show sales for" aria-label="Sales date range" value={dateRange} onChange={event => setDateRange(event.target.value as DateRange)} options={RANGES} className="w-44" />
      <SegmentedControl label="Chart grouping" value={granularity} onChange={setGranularity} options={GROUPING} />
    </>} />

    <Card className="sales-summary !border-0 !bg-transparent !p-0 !shadow-none">
      <div className="sales-summary-grid">
        <div className="sales-summary-primary">
          <p className="text-sm opacity-80">Sales before returns</p>
          <p className="mt-3 break-words font-heading text-4xl font-semibold tracking-tight sm:text-5xl">{seriesQuery.isLoading ? "Loading…" : seriesQuery.isError || !observed.length ? "Unavailable" : periodMoney}</p>
          <p className="mt-4 text-sm opacity-80">{period}</p>
          <p className="mt-2 text-xs opacity-80">Full days, weeks or months are shown. The first may start before your selected range.</p>
        </div>
        <div className="sales-summary-secondary">
          <p className="font-mono text-3xl font-semibold">{seriesQuery.isLoading ? "…" : seriesQuery.isError || !observed.length ? "—" : fmtNumber(periodUnits)}</p>
          <p className="mt-1 text-sm opacity-80">items sold, before returns</p>
          <p className="mt-4 text-xs leading-relaxed opacity-80">{mixed ? "Mixed currencies are shown separately." : "Your recorded sales in the date range above."}</p>
        </div>
        <div className="sales-summary-secondary"><p className="text-sm text-content-muted">This month’s sales</p><p className="mt-3 break-words font-mono text-2xl font-semibold text-content"><BucketMoney bucket={summary.month} currency={summary.currency} /></p><p className="mt-3 text-xs text-content-muted">{dateLabel(summary.month.period_start)} – {dateLabel(summary.as_of)} · month in progress</p></div>
      </div>
    </Card>

    <div className="sales-analysis-grid">
      <div className="min-w-0 space-y-3">
        <ChartFrame title="How sales changed" description="Higher points mean more sales. Gaps mean there are no records." height={280}
          controls={!mixed && <Select size="sm" aria-label="Chart measure" value={metric} onChange={event => setMetric(event.target.value as typeof metric)} options={[{ value: "revenue", label: "Sales amount" }, { value: "units", label: "Items sold" }]} />}
          state={seriesQuery.isLoading ? "loading" : seriesQuery.isError ? "error" : !observed.length ? "empty" : "ready"}
          emptyTitle="No sales history for this date range" emptyReason={<>Try another period, or connect a sales source and import your history. <span className="mt-3 block">{connectSource}</span></>}
          onRetry={() => void seriesQuery.refetch()}>
          <div role="img" aria-label={`${chartMetric === "revenue" ? "Sales amount" : "Items sold"} by ${granularity}. Exact values are in the sales history table below.`}>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={chartData} margin={{ top: 15, right: 16, left: 8, bottom: 10 }}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="bucket" {...AXIS_PROPS} tickFormatter={value => format(parseISO(value), granularity === "month" ? "MMM yy" : "d MMM")} minTickGap={32} />
                <YAxis {...AXIS_PROPS} width={76} tickFormatter={value => chartMetric === "revenue" ? formatPrice(value as number, series?.currency, { compact: true }) : fmtNumber(value as number)} />
                <Tooltip content={<ChartTooltip labelFormatter={dateLabel} series={[{ key: chartMetric, label: chartMetric === "revenue" ? "Sales before returns" : "Items sold", kind: "actual", format: money }]} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
                <Line type="linear" dataKey={chartMetric} stroke="var(--chart-actual)" strokeWidth={2.5} dot={chartData.length < 16} connectNulls={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartFrame>
        {seriesQuery.isSuccess && observed.length > 0 && <>
          {trend && <p className="t-body font-medium text-content">{trend}</p>}
          {mixed && <p className="text-sm text-content-muted">Amounts use different currencies. This chart compares items sold instead.</p>}
          <p className="text-xs text-content-muted">The latest {granularity} is still in progress. A zero means no sales were recorded after trading began; a gap means no history is available.</p>
          <details className="border-t border-line pt-3">
            <summary className="focus-ring cursor-pointer rounded py-2 text-sm font-medium text-content">See exact sales history</summary>
            <Table data={series?.series ?? []} rowKey={p => p.bucket} columns={historyColumns} caption="Sales history, before returns" density="compact" maxHeight={320} />
          </details>
        </>}
      </div>

      <Section title="What sold best" description="Ranked by items sold. Choose the product reporting period." divider={false}
        actions={<Select size="sm" aria-label="Product sales period" value={topPeriod} onChange={event => setTopPeriod(event.target.value as TopProductPeriod)} options={TOP_PERIODS} />}>
        {topQuery.isLoading ? <LoadingState variant="table" rows={5} label="Loading products" />
          : topQuery.isError ? <ErrorState title="Product sales unavailable" retryLabel="Retry products" onRetry={() => void topQuery.refetch()} />
          : !topQuery.data?.products.length ? <UnavailableState title="No sales recorded for this period" reason="Try another period, or connect a sales source and import your history." action={connectSource} />
          : <Table data={topQuery.data.products.map((p, i) => ({ ...p, rank: i + 1 }))} rowKey={p => p.sku_id} columns={productColumns} caption="Best-selling products" density="compact" mobile="cards" maxHeight={440} />}
      </Section>
    </div>

    {branchesQuery.isError ? <ErrorState title="Location comparison unavailable" retryLabel="Retry locations" onRetry={() => void branchesQuery.refetch()} /> : <BranchSales grouping="location" period={branchesQuery.data?.period_start ? `${dateLabel(branchesQuery.data.period_start)} – ${dateLabel(branchesQuery.data.as_of)}` : period} rows={(branchesQuery.data?.branches ?? []).map(row => ({ name: row.name, amount: row.gross_revenue, units: row.units_sold, currency: row.currency, revenue_by_currency: row.revenue_by_currency }))} unassigned={branchesQuery.data?.unassigned_records} />}

    <Section title="Today · live feed" description={`Recorded totals · updated ${format(parseISO(summary.as_of), "d MMM, HH:mm")} · times shown in your local timezone`} actions={<LiveIndicator />}>
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricTile label="Sales before returns" provenance="recorded" value={<BucketMoney bucket={summary.today} currency={summary.currency} />} />
        <MetricTile label="Items sold" provenance="recorded" value={fmtNumber(summary.today.units_sold)} />
        <MetricTile label="Sales records" provenance="recorded" value={fmtNumber(summary.today.transactions)} hint={summary.today.returns ? `${fmtNumber(summary.today.returns)} items returned` : "No returns today"} />
      </div>
    </Section>

    <details className="rounded-2xl border border-line bg-surface p-6">
      <summary className="focus-ring cursor-pointer rounded py-1 font-medium text-content">Calendar totals & comparisons</summary>
      <p className="mt-3 text-sm text-content-muted">Comparisons use the same elapsed time in the previous calendar period. Sales amounts are before returns. Sales records may contain multiple items.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">{([["This year", summary.year, "the same elapsed period last year"], ["This month", summary.month, "the same elapsed period last month"], ["This week", summary.week, "the same elapsed period last week"]] as const).map(([label, b, baseline]) =>
        <MetricTile key={label} label={label} provenance="recorded" value={<BucketMoney bucket={b} currency={summary.currency} />}
          hint={<>{fmtNumber(b.units_sold)} items sold<span className="mt-1 block">{b.revenue_delta == null ? "Comparison unavailable" : `${Math.abs(b.revenue_delta * 100).toFixed(1)}% ${b.revenue_delta >= 0 ? "more" : "less"} sales`} · vs {baseline}</span></>} />)}</div>
      <p className="mt-4 text-sm text-content-muted">Average sales amount per record this month: {month?.gross_revenue == null || !month.transactions ? "Unavailable" : formatPrice(month.gross_revenue / month.transactions, month.currency)}</p>
    </details>
  </>);
};

function BucketMoney({ bucket, currency }: { bucket: SalesBucket; currency: string | null }) {
  const { formatPrice } = useFormattedCurrency();
  return <>{bucket.gross_revenue != null ? formatPrice(bucket.gross_revenue, bucket.currency ?? currency) : Object.entries(bucket.revenue_by_currency).map(([code, value]) => formatPrice(value, code)).join(" · ") || "Unavailable"}{bucket.gross_revenue == null && <span className="mt-1 block font-sans text-xs font-normal text-content-muted">Mixed currencies · shown separately</span>}</>;
}
```

Notes for the implementer:
- If `TopProductRow` / `SalesTimeseriesPoint` are not exported names, use the exported ones from `src/api/salesAnalytics.ts` (both are `export interface` today at lines 33 and 57).
- `MetricTile`'s value slot renders inside `.t-kpi` (28px); `BucketMoney`'s mixed-currency note is a block span and stays legible. If the 28px money overflows at 390px, add `className="min-w-0"` to the grid — do not shrink `.t-kpi`.

- [ ] **Step 4: Delete the float hack** — remove `.sales-overview > button { float: right; }` from `src/styles/index.css` (line 458).

- [ ] **Step 5: Update the e2e spec** — in `e2e/sales-analytics-design.spec.ts` lines 68–69:

```ts
          await page.getByRole("radio", { name: "Daily", exact: true }).click();
          await expect(page.getByRole("radio", { name: "Daily", exact: true })).toHaveAttribute("aria-checked", "true");
```

- [ ] **Step 6: Run tests, typecheck**

Run: `npx vitest run src/pages/SalesAnalytics.test.tsx && npx tsc --noEmit`
Expected: PASS (12 tests), tsc clean.

- [ ] **Step 7: Commit**

```bash
git commit -m "feat(sales): SalesAnalytics on the kit; heading survives unavailable sources" -- src/pages/SalesAnalytics.tsx src/pages/SalesAnalytics.test.tsx src/styles/index.css e2e/sales-analytics-design.spec.ts
```

---

### Task 4: ClientReports tables onto DataTable

`ClientReports` (the imported-reports branch of Sales) has a private
`ReportTable` with no sorting and no caption. Replace it with `Table`.
Its layout (hero card first child of `.sales-imported`, asserted by the e2e
spec) stays.

**Files:**
- Modify: `frontend/src/components/dashboard/ClientReports.tsx`
- Modify: `frontend/src/components/dashboard/ClientReports.test.tsx` (exists — append, do not overwrite)

**Interfaces:**
- Consumes: `Table`, `Column` with `rowHeader`, `sortValue` (Task 1).

- [ ] **Step 1: Write the failing test**

```tsx
// src/components/dashboard/ClientReports.test.tsx
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { ClientReports, type ClientReportData } from "./ClientReports";

const report: ClientReportData = {
  industry: "fashion", currency: "INR", imported_at: "2026-10-20T00:00:00Z",
  sales: { period: "Apr–Sep 2026", net_amount: 1000, net_units: 10, rows: 2, stores: [{ name: "North", net_amount: 600, net_units: 6 }, { name: "South", net_amount: 400, net_units: 4 }] },
  gross_profit: { period: "Apr–Sep 2026", net_sales: 1000, sales_ex_tax: 900, cogs_ex_tax: 500, profit: 400, margin_pct: 44.4, rows: 2,
    stores: [{ name: "North", profit: 100, sales_ex_tax: 500 }, { name: "South", profit: 300, sales_ex_tax: 400 }], top_skus: [{ sku: "K-1", profit: 50, units: 2 }] },
  purchases: { period: "Apr–Sep 2026", net_amount: 700, net_units: 7, rows: 3, suppliers: [{ name: "Acme", net_amount: 700, net_units: 7 }] },
  limitations: ["Reports are not reconciled."], sources: ["sales.xlsx"],
};

it("lists report tables with captions, row headers and sortable profit", () => {
  render(<ClientReports report={report} />);
  const table = screen.getByRole("table", { name: "Profit by branch" });
  expect(within(table).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["South", "North"]);
  fireEvent.click(within(table).getByRole("button", { name: /Gross profit/ }));
  expect(within(table).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["North", "South"]);
  expect(screen.getByRole("table", { name: "Supplier purchases" })).toBeInTheDocument();
});
```

(The first click on a sortable header sorts ascending; check `Table.tsx`'s
`setSort` toggle and flip the two expected arrays if it starts descending.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/components/dashboard/ClientReports.test.tsx`
Expected: FAIL — no table named "Profit by branch".

- [ ] **Step 3: Implement** — delete `ReportTable`; add above the component's `return`:

```tsx
type Row = { key: string; name: string; a: number; b: number };
const cols = (h: [string, string, string], fa: (n: number) => string, fb: (n: number) => string): Column<Row>[] => [
  { key: "name", header: h[0], rowHeader: true, priority: "primary", sortValue: r => r.name, render: r => r.name },
  { key: "a", header: h[1], align: "right", sortValue: r => r.a, render: r => fa(r.a) },
  { key: "b", header: h[2], align: "right", priority: "secondary", sortValue: r => r.b, render: r => fb(r.b) },
];
```
and replace the three `<ReportTable …/>` uses:

```tsx
<Table caption="Profit by branch" mobile="cards" rowKey={r => r.key} columns={cols(["Branch", "Sales excl. tax", "Gross profit"], money, money)}
  data={[...profitBranches].sort((a, b) => b.profit - a.profit).map(r => ({ key: r.name, name: r.name, a: r.sales_ex_tax, b: r.profit }))} />
<Table caption="Products earning the most profit" mobile="cards" rowKey={r => r.key} columns={cols(["SKU", "Reported units", "Gross profit"], count, money)}
  data={report.gross_profit.top_skus.map(r => ({ key: r.sku, name: r.sku, a: r.units, b: r.profit }))} />
<Table caption="Supplier purchases" mobile="cards" rowKey={r => r.key} columns={cols(["Supplier", "Net units", "Net purchases"], count, money)}
  data={report.purchases.suppliers.map(r => ({ key: r.name, name: r.name, a: r.net_units, b: r.net_amount }))} />
```
Import `Table, type Column` from `@/components/ui/Table`. Keep every surrounding `Card`, title and paragraph.

- [ ] **Step 4: Run tests** — `npx vitest run src/components/dashboard src/pages/SalesAnalytics.test.tsx` → PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(sales): imported-report tables use DataTable with captions and sorting" -- src/components/dashboard/ClientReports.tsx src/components/dashboard/ClientReports.test.tsx
```

---

### Task 5: LiveSales onto the kit

Problems fixed: a failed `shopifyLive` request leaves `PageLoader` spinning
forever (`if (isLoading || !data)`); a local `Kpi` card; uppercase 10px labels;
emerald gradients and a pulsing dot; inline styles; no test file.

**Files:**
- Modify: `frontend/src/pages/LiveSales.tsx`
- Create: `frontend/src/pages/LiveSales.test.tsx`

**Interfaces:**
- Consumes: `QueryBoundary`, `MetricTile`, `PageHeader`, `Section`, `UnavailableState`, `LoadingState`.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/pages/LiveSales.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

const live = vi.hoisted(() => vi.fn());
vi.mock("@/api/integrations", () => ({ integrationsApi: { shopifyLive: live } }));
vi.mock("@/hooks/useWebSocket", () => ({ useWebSocket: () => ({ isConnected: false, subscribe: () => () => {} }) }));
import { LiveSalesPage } from "./LiveSales";

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><LiveSalesPage /></MemoryRouter></QueryClientProvider>);

it("shows a retryable error instead of loading forever when the feed fails", async () => {
  live.mockRejectedValue(new Error("offline"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry live sales" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Live Sales" })).toBeInTheDocument();
});

it("labels today's figures as recorded and keeps an observed zero", async () => {
  live.mockResolvedValue({ connected: true, today_units: 0, today_revenue: 0, today_orders: 0, last_sale_at: null, sparkline_hourly: [0, 0], recent: [] });
  renderPage();
  expect(await screen.findByText("Units sold today")).toBeInTheDocument();
  expect(screen.getAllByText("Recorded").length).toBe(4);
  expect(screen.getByText("No sale recorded yet today")).toBeInTheDocument();
});

it("asks to connect a store when none is connected", async () => {
  live.mockResolvedValue({ connected: false, today_units: 0, today_revenue: 0, today_orders: 0, sparkline_hourly: [], recent: [] });
  renderPage();
  expect(await screen.findByRole("link", { name: /Connect Shopify/ })).toHaveAttribute("href", "/workspace/integrations");
});
```

- [ ] **Step 2: Run to verify it fails** — `npx vitest run src/pages/LiveSales.test.tsx` → FAIL (spinner forever; no "Recorded").

- [ ] **Step 3: Implement** — replace the component body below the hooks. Delete `Kpi`. Keep `LIVE_KEY`, the query, and the WebSocket effect exactly.

```tsx
import { MetricTile } from "@/components/ui/MetricTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";

function Sparkline({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  return (
    <div className="flex h-24 items-end gap-1" role="img" aria-label={`Units per hour for the last ${data.length} hours, highest ${max}`}>
      {data.map((v, i) => <div key={i} className="flex-1 rounded-t bg-[var(--chart-actual)] opacity-80" style={{ height: `${Math.max(2, (v / max) * 100)}%` }} title={`${v} units`} />)}
    </div>
  );
}

export const LiveSalesPage = () => {
  const qc = useQueryClient();
  const { isConnected, subscribe } = useWebSocket();
  const query = useQuery({ queryKey: LIVE_KEY, queryFn: integrationsApi.shopifyLive, refetchInterval: 30_000 });
  useEffect(() => subscribe((evt) => { if (evt.type === "sale.created") void qc.invalidateQueries({ queryKey: LIVE_KEY }); }), [subscribe, qc]);

  return (
    <div className="space-y-6">
      <PageHeader title="Live Sales" description="Real-time order activity from your connected Shopify store."
        actions={<span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-medium text-content-muted">
          <span aria-hidden="true" className={clsx("h-2 w-2 rounded-full", isConnected ? "bg-emerald-500" : "bg-surface-3")} />{isConnected ? "Live" : "Polling"}</span>} />
      <QueryBoundary query={query} loading={<LoadingState variant="card" label="Loading live sales" />} errorTitle="Live sales unavailable">
        {(data) => !data.connected ? (
          <UnavailableState title="No store connected"
            reason="Connect a Shopify store to start monitoring live sales. Orders flow in automatically every few minutes, or instantly via webhooks once deployed."
            action={<Link to="/workspace/integrations" className="focus-ring inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-fg)]"><Plug size={15} aria-hidden="true" />Connect Shopify</Link>} />
        ) : (<>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricTile label="Revenue today" provenance="recorded" icon={<DollarSign size={16} aria-hidden="true" />} value={data.today_revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} hint="In your store's currency" />
            <MetricTile label="Units sold today" provenance="recorded" icon={<Package size={16} aria-hidden="true" />} value={fmtCompact(data.today_units)} />
            <MetricTile label="Orders today" provenance="recorded" icon={<Receipt size={16} aria-hidden="true" />} value={fmtCompact(data.today_orders)} />
            <MetricTile label="Last sale" provenance="recorded" icon={<Clock size={16} aria-hidden="true" />} value={data.last_sale_at ? fmtRelative(data.last_sale_at) : null} unavailableReason="No sale recorded yet today" />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Section className="lg:col-span-2" title="Units — last 24 hours" description="Hourly order volume" divider={false}>
              {data.sparkline_hourly.some((v) => v > 0) ? <Sparkline data={data.sparkline_hourly} /> : <p className="t-body py-8 text-center">No sales in the last 24 hours yet.</p>}
            </Section>
            <Section title="Recent orders" description="Most recent line items" divider={false}>
              {data.recent.length === 0 ? <p className="t-body py-6 text-center">Waiting for the first sale…</p> : (
                <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                  {data.recent.map((r, i) => (
                    <li key={`${r.order_id}-${i}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0"><p className="truncate text-sm font-medium text-content">{r.sku_code ?? "—"}</p><p className="truncate text-xs text-content-subtle">{r.description ?? r.order_id ?? ""}</p></div>
                      <div className="shrink-0 text-right"><p className="text-sm font-medium tabular-nums text-content">{r.units}×</p><p className="text-xs text-content-subtle">{fmtRelative(r.sale_time)}</p></div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
          <p className="text-xs text-content-subtle">Updates arrive live over websocket when available, and are refreshed at least every 30s. Polling pulls new orders every 5 minutes; webhooks deliver instantly once SANKET is deployed on a public URL.</p>
        </>)}
      </QueryBoundary>
    </div>
  );
};
```

`QueryBoundary`'s error state uses `ErrorState`'s default "Try again" label;
add a `retryLabel?: string` prop to `QueryBoundary` that it passes to
`ErrorState`, and pass `retryLabel="Retry live sales"` here. Add a test for it
to `StateViews.test.tsx`:

```tsx
it("QueryBoundary passes its retry label to the error state", () => {
  render(<QueryBoundary query={{ data: undefined, isLoading: false, isError: true, refetch: vi.fn() }} retryLabel="Retry live sales">{() => null}</QueryBoundary>);
  expect(screen.getByRole("button", { name: "Retry live sales" })).toBeInTheDocument();
});
```

Drop now-unused imports (`Card`, `Button`, `PageLoader`, `ShoppingCart`, `TrendingUp`). Note "No sale recorded yet today" is a reason, not a zero: a store with no `last_sale_at` has no last sale to show. The label "Today's Revenue" etc. changes to sentence case; no test referenced the old labels.

- [ ] **Step 4: Run tests** — `npx vitest run src/pages/LiveSales.test.tsx src/components/ui/StateViews.test.tsx && npx tsc --noEmit` → PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(sales): LiveSales on the kit; a failed feed no longer spins forever" -- src/pages/LiveSales.tsx src/pages/LiveSales.test.tsx src/components/ui/StateViews.tsx src/components/ui/StateViews.test.tsx
```

---

### Task 6: Forecasts — method switch, header, summary tiles, no demo labels

Problems fixed: the method switch is two `aria-pressed` buttons; `SKU_LABELS`
is hard-coded demonstration data used as a label fallback (guardrail 4);
`SummaryCard` shows "Unknown" as a value instead of the unavailable state;
export buttons are hand-styled; the industry pill uses an inline gradient.

**Files:**
- Modify: `frontend/src/pages/Forecasts.tsx` (`ForecastMethods`, `SKU_LABELS`, `SummaryCard`, `// ── Page Header ──` block, `// Summary KPIs` block, SKU label lookup)
- Modify: `frontend/src/pages/Forecasts.test.tsx:110` and two new tests

**Interfaces:**
- Consumes: `SegmentedControl`, `MetricTile`, `PageHeader` (with `eyebrow`, `actions`), `Button`.

- [ ] **Step 1: Write the failing tests** — append to `Forecasts.test.tsx`:

```tsx
it("offers the forecast method as a single choice", async () => {
  api.average.mockResolvedValue({ status: "available", rows: [], limitations: [], source_periods: [] });
  renderPage();
  const group = await screen.findByRole("radiogroup", { name: "Forecast method" });
  expect(within(group).getByRole("radio", { name: "Average-sales projection" })).toHaveAttribute("aria-checked", "true");
});

it("shows unrecorded coverage as unavailable, not as a value, and labels provenance", async () => {
  setForecast(response(2, { omitted_count: null as unknown as number }));
  renderPage();
  expect(await screen.findByText("Coverage was not recorded for this run")).toBeInTheDocument();
  expect(screen.queryByText("Unknown")).not.toBeInTheDocument();
  expect(screen.getAllByText("Recorded").length).toBeGreaterThanOrEqual(4);
});
```
Add `within` to the `@testing-library/react` import. Change line 110 to
`expect(screen.getByRole("radio", { name: "Chronos model" })).toBeInTheDocument();`.
Use the `renderPage` helper already defined in the file (check its name around line 90 and reuse it).

- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/pages/Forecasts.test.tsx` → FAIL.

- [ ] **Step 3: Implement**

`ForecastMethods` return when the projection is available:

```tsx
return <div className="space-y-5">
  <SegmentedControl label="Forecast method" value={method === "model" ? "model" : "average"} onChange={setMethod}
    options={[{ value: "average", label: "Average-sales projection" }, { value: "model", label: "Chronos model" }]} />
  {method === "model" ? <ChronosForecastPage /> : <AverageSalesProjection />}
</div>;
```

Delete the `SKU_LABELS` constant and change the label line in the SKU grid to
`const labelToShow = skuInfo?.name || codeToShow;`.

Delete `SummaryCard`. Replace the `{/* Summary KPIs */}` grid:

```tsx
<div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
  <MetricTile label="SKUs forecast" provenance="recorded" icon={<Layers size={16} aria-hidden="true" />} value={fmtCompact(totalSkus)} hint="SKUs in the saved run" />
  <MetricTile label="Not forecast" provenance="recorded" icon={<AlertCircle size={16} aria-hidden="true" />}
    value={result?.omitted_count == null ? null : fmtCompact(result.omitted_count)} unavailableReason="Coverage was not recorded for this run"
    hint={result?.omitted_count ? "See recorded omissions below" : "No omissions recorded"} />
  <MetricTile label="Horizon" provenance="recorded" icon={<Clock size={16} aria-hidden="true" />} value={actualHorizon ?? null} unit="weeks" hint="Saved forecast horizon" />
  <MetricTile label="Model" provenance="recorded" icon={<BarChart2 size={16} aria-hidden="true" />} value={source.short} hint={source.isModel ? "As reported by the forecast service" : "Not a model forecast"} />
</div>
```
Caution: test "never substitutes a decision-derived plan" asserts `queryByText(/not a model forecast/i)` is absent — that test has no result, so the tiles do not render; unchanged.
The `Horizon` tile previously rendered `${actualHorizon}w`; test "Saved forecast: 2 weeks" reads the provenance line, not the tile.

Replace the `{/* ── Page Header ── */}` block:

```tsx
<PageHeader eyebrow={<>{icon} {displayName}</>} title="Demand Forecasts"
  description="Expected demand by SKU, with a restrained range showing likely variation. Start with the recommendation; open settings only when you need them."
  actions={currentResult && <>
    <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.forecastXlsx(industry).catch(() => toast.error("Export failed"))}>Excel</Button>
    <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.signalsCsv(industry).catch(() => toast.error("Export failed"))}>Signals CSV</Button>
  </>} />
```
Remove `gradient` / `industryGradient` only if Task 8 has also removed its use in the horizon presets; until then leave the import.

- [ ] **Step 4: Run tests** — `npx vitest run src/pages/Forecasts.test.tsx && npx tsc --noEmit` → PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(forecasts): method switch, header and KPI tiles on the kit; drop demo SKU labels" -- src/pages/Forecasts.tsx src/pages/Forecasts.test.tsx
```

---

### Task 7: Forecasts — per-SKU cards use ForecastChart; honest change figure

Problems fixed: `SkuForecastChart` duplicates the forecast chart with raw hex
colours (`#94a3b8`, `#fff`, `#e2e8f0`), a solid expected line (the contract is
dashed), an icon-only expand button with no name, a pulsing status dot, and a
change percentage computed against `p50[0] || 1` (a fabricated base when the
first week is 0).

**Files:**
- Modify: `frontend/src/pages/Forecasts.tsx` (`SkuForecastChart`, the per-SKU grid)
- Test: `frontend/src/pages/Forecasts.test.tsx`

**Interfaces:**
- Consumes: `ForecastChart` (`compact`, `height`, `unitLabel`), `ChartLegend`.
- Produces: `export function skuChange(rows: ForecastRow[]): number | null` from `Forecasts.tsx` — percentage change first→last week of P50, `null` when fewer than two rows or the first P50 is not > 0.

- [ ] **Step 1: Write the failing tests**

```tsx
import { skuChange } from "@/pages/Forecasts";

it("computes change only against a positive first week", () => {
  const row = (p50: number) => ({ sku_id: "s", forecast_date: "2026-10-26", p10: 0, p50, p90: 0 });
  expect(skuChange([row(10), row(15)])).toBeCloseTo(50);
  expect(skuChange([row(0), row(15)])).toBeNull();
  expect(skuChange([row(10)])).toBeNull();
});

it("names each SKU chart's size toggle", async () => {
  setForecast(response(1));
  renderPage();
  const toggle = await screen.findByRole("button", { name: "Expand chart for Kurti 1" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});
```

- [ ] **Step 2: Run to verify they fail** — FAIL (`skuChange` not exported; no named toggle).

- [ ] **Step 3: Implement** — replace `SkuForecastChart` with:

```tsx
export function skuChange(rows: ForecastRow[]): number | null {
  if (rows.length < 2 || !(rows[0].p50 > 0)) return null;
  return ((rows[rows.length - 1].p50 - rows[0].p50) / rows[0].p50) * 100;
}

function SkuForecastChart({ skuId, skuCode, skuLabel, rows }: { skuId: string; skuCode?: string; skuLabel: string; rows: ForecastRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const p50 = rows.map((r) => r.p50);
  const change = skuChange(rows);
  const rec = getForecastSummary(rows);
  return (
    <article aria-label={skuLabel} className="min-w-0 rounded-2xl border border-line bg-surface shadow-sm">
      <header className="flex items-start justify-between gap-3 border-b border-line p-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2"><span className="rounded border border-line bg-surface-2 px-1.5 py-px font-mono text-[11px] text-content-muted">{skuCode || skuId}</span><span className="t-card truncate">{skuLabel}</span></p>
          <p className="mt-1.5 text-xs text-content-muted">{rows.length} weeks · Peak expected <strong className="font-medium text-content">{fmtCompact(Math.max(...p50))}</strong> · Lowest <strong className="font-medium text-content">{fmtCompact(Math.min(...p50))}</strong></p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs font-medium tabular-nums text-content-muted" title="Change in expected demand, first to last forecast week">{change == null ? "Change —" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`}</span>
          <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-label={`${expanded ? "Collapse" : "Expand"} chart for ${skuLabel}`}
            className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-content-subtle transition-colors duration-fast ease-standard hover:bg-surface-2 hover:text-content">
            {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        </div>
      </header>
      <div className="p-4"><ForecastChart rows={rows} compact height={expanded ? 300 : 200} unitLabel="units / week" /></div>
      <footer className="flex items-start gap-3 border-t border-line px-4 py-3">
        <span aria-hidden="true" className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", rec.dotCls)} />
        <div className="min-w-0"><p className="text-xs font-medium text-content">{rec.badge}</p><p className="mt-0.5 text-xs leading-relaxed text-content-muted">{rec.message}</p></div>
      </footer>
    </article>
  );
}
```
Remove `badgeCls` from `getForecastSummary`'s return objects (now unused) and
`TrendingUp`, `TrendingDown`, `Minus`, `ComposedChart`, `Area`, `Line`, `XAxis`, `YAxis`, `CartesianGrid`, `Tooltip`, `ResponsiveContainer`, `ReferenceLine` imports if nothing else uses them. Import `ForecastChart` from `@/components/charts/ForecastChart` and `ChartLegend` from `@/components/charts/kit`.

Above the per-SKU grid (after the pagination row), add one shared legend:

```tsx
<ChartLegend items={[{ label: "Expected demand", color: "var(--chart-forecast)", style: "dashed" }, { label: "80% model interval (coverage not validated)", color: "var(--chart-forecast)", style: "band" }]} />
```
and drop the `accent` prop from the `<SkuForecastChart …/>` call.

- [ ] **Step 4: Run tests** — `npx vitest run src/pages/Forecasts.test.tsx src/components/charts && npx tsc --noEmit` → PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(forecasts): SKU cards use the forecast chart contract; no change % from a zero base" -- src/pages/Forecasts.tsx src/pages/Forecasts.test.tsx
```

---

### Task 8: Forecasts — settings, location table, omissions, run-details drawer

Problems fixed: horizon presets are ad-hoc buttons with an inline gradient and
a tiny "REC" badge; location and SKU pickers are raw selects; the location
table and omission list are hand-built; long model detail sits in the main
flow. The spec's "run history" drawer is reduced to **run details**: the API
has no run-history endpoint (`src/api/forecasts.ts` exposes `latest`,
`refresh`, `generate`, `backtest`, `health` only), so the drawer shows the
saved run's facts and the uncertainty guide. The run status line
(`ForecastRunStatus`, a live region) stays inline so status changes are
announced.

**Files:**
- Modify: `frontend/src/pages/Forecasts.tsx` (`QuantileGuide`, `LocationForecastView`, `// ── What produced this result ──`, `// ── Configure Run ──`, `// ── Progressive disclosure ──`, `// Per-SKU Charts` location card, search/pagination row, omitted block)
- Test: `frontend/src/pages/Forecasts.test.tsx`

**Interfaces:**
- Consumes: `SegmentedControl`, `Select`, `Input`, `Table` (`rowHeader`), `Drawer`, `Section`, `Button`.

- [ ] **Step 1: Write the failing tests**

```tsx
it("opens run details in a drawer with the model detail and uncertainty guide", async () => {
  setForecast(response(1));
  renderPage();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Run details" }));
  const drawer = screen.getByRole("dialog", { name: "Run details" });
  expect(within(drawer).getByText(/History used: complete weeks before 2026-10-26/)).toBeInTheDocument();
  expect(within(drawer).getByText("P50 — Expected")).toBeInTheDocument();
});

it("chooses the horizon from a single-choice control that marks the recommendation", async () => {
  setForecast(response(1));
  renderPage();
  await userEvent.setup().click(await screen.findByText("Forecast settings"));
  const group = screen.getByRole("radiogroup", { name: "Forecast horizon" });
  expect(within(group).getByRole("radio", { name: "12w · recommended" })).toHaveAttribute("aria-checked", "true");
});

it("lists omitted SKUs in a table", async () => {
  setForecast(response(1, { omitted: [{ sku_id: "sku-7", reason: "never_sold" } as never] }));
  renderPage();
  expect(await screen.findByRole("table", { name: "SKUs not forecast" })).toBeInTheDocument();
});
```
(For the omitted fixture, copy the exact `omitted` entry shape used by the
existing "lists SKUs that were not forecast and why" test at line 179.)

- [ ] **Step 2: Run to verify they fail** — FAIL.

- [ ] **Step 3: Implement**

`QuantileGuide`: drop the `accent` prop and the per-card rose/emerald/accent
fills; render three bordered cards (`rounded-xl border border-line bg-surface p-4`)
with label, badge text as `t-label`, description and use line. Keep the three
label strings exactly ("P10 — Conservative", "P50 — Expected", "P90 — Optimistic").

`LocationForecastView`:

```tsx
function LocationForecastView({ skuId, runId }: { skuId: string; runId: string | undefined }) {
  const [location, setLocation] = useState("");
  const query = useQuery({ queryKey: ["location-forecast", skuId, runId], queryFn: () => locationsApi.forecast(skuId, runId) });
  return <QueryBoundary query={query} loading={<LoadingState variant="table" rows={3} label="Loading location forecast" />} errorTitle="Location forecast could not be loaded.">
    {(data) => {
      const weeks = Math.max(0, ...data.locations.map((l) => l.p50.length));
      const dates = data.locations[0]?.forecast_dates ?? [];
      type Loc = (typeof data.locations)[number];
      const columns: Column<Loc>[] = [
        { key: "name", header: "Location", rowHeader: true, render: (l) => l.name },
        ...Array.from({ length: weeks }, (_, i): Column<Loc> => ({
          key: `w${i}`, header: dates[i] ? format(parseISO(dates[i]), "d MMM yyyy") : `Week ${i + 1}`, align: "right",
          render: (l) => <span title={`P10 ${l.p10[i]} – P90 ${l.p90[i]}`}><span aria-label={`${l.p50[i].toLocaleString()} expected units; uncertainty range ${l.p10[i].toLocaleString()} to ${l.p90[i].toLocaleString()} units`}>{l.p50[i].toLocaleString()} units</span><span className="sr-only">, range {l.p10[i].toLocaleString()} to {l.p90[i].toLocaleString()} units</span></span>,
        })),
      ];
      return <div className="space-y-3">
        {data.locations.length > 0 && <Select size="sm" className="w-56" aria-label="Forecast location" value={location} onChange={(e) => setLocation(e.target.value)}
          options={[{ value: "", label: "All locations" }, ...data.locations.map((l) => ({ value: l.code, label: l.name }))]} />}
        {data.degraded && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">Location split incomplete: {data.unassigned_share == null ? "Unknown" : Math.round(data.unassigned_share * 100)}% of sales have no location</p>}
        {!data.locations.length ? <p className="t-body">{data.reason}</p>
          : <Table caption="Expected units per location and forecast week. Exact values include the uncertainty range." density="compact" rowKey={(l) => l.location_id}
              columns={columns} data={data.locations.filter((l) => !location || l.code === location)} />}
      </div>;
    }}
  </QueryBoundary>;
}
```
Existing test assertion `getByTitle("P10 1 – P90 5")` → `toHaveTextContent("3")` holds: the title span contains "3 units".

Provenance line (`// ── What produced this result ──`): keep the two
sentences that tests read (`{source.short} · Saved forecast: {actualHorizon} weeks · {displayName}`
and the "No external signals applied…" sentence with its `Hybrid forecasts`
link, classes unchanged), drop the Info icon tile, render as a
`rounded-2xl border border-line bg-surface p-4` row with a right-aligned
`<Button variant="secondary" size="sm" onClick={() => setDetailsOpen(true)}>Run details</Button>`.
Move `source.detail` and the `history_end` sentence into the drawer:

```tsx
const [detailsOpen, setDetailsOpen] = useState(false);
// …
<Drawer open={detailsOpen} onClose={() => setDetailsOpen(false)} title="Run details" description={`${source.short} · ${actualHorizon} weeks · ${displayName}`} width="lg">
  <div className="space-y-6">
    <Section title="Model" divider={false}><p className="t-body">{source.detail}</p>
      {result?.history_end && <p className="t-body mt-2">History used: complete weeks before {result.history_end} (weeks start Monday, UTC).</p>}</Section>
    <Section title="How uncertainty is shown"><QuantileGuide /></Section>
  </div>
</Drawer>
```
Delete the `// ── Progressive disclosure ──` `<details>` (its content now lives in the drawer).

Horizon presets in `// ── Configure Run ──`:

```tsx
<SegmentedControl label="Forecast horizon" value={String(horizon)} onChange={(v) => handleHorizonChange(Number(v))}
  options={presets.map(({ label, weeks, recommended }) => ({ value: String(weeks), label: recommended ? `${label} · recommended` : label }))} />
<p className="mt-2 text-xs text-content-subtle">{INDUSTRY_HORIZON_HINT[industry]}</p>
```
Replace the uppercase 10px labels with `t-label`. Remove the `className="btn-primary tactile-press …"` override on the Refresh button (keep `icon`, `loading`, `onClick` and its text). Now remove `gradient` and the `industryGradient` import.

Location card (`By location`): wrap in `<Section title="By location" divider={false}>`; the SKU search becomes
`<Input type="search" aria-label="Location forecast SKU search" label="Find a SKU" placeholder="Search product or SKU" … />`
and the SKU picker `<Select size="sm" className="w-72" aria-label="Location forecast SKU" … options={[{ value: "", label: "Choose SKU" }, …entries.map(([id, l]) => ({ value: id, label: `${l.code} · ${l.name}` }))]} />`.

Search forecasts → `<Input type="search" aria-label="Search forecasts" label="Search forecasts" … />` (role `searchbox`, name unchanged).
Pagination buttons → `<Button variant="secondary" size="sm" aria-label="Previous page" …>Previous</Button>` / `Next page`.

Omitted block:

```tsx
{omitted.length > 0 && <Section title={`${omitted.length} SKU${omitted.length === 1 ? "" : "s"} not forecast`}>
  <Table caption="SKUs not forecast" density="compact" rowKey={(o) => o.sku_id} data={omitted}
    columns={[{ key: "sku", header: "SKU", rowHeader: true, render: (o) => <span className="font-mono">{skuLookup.get(o.sku_id)?.code ?? o.sku_id}</span> },
      { key: "why", header: "Reason", render: (o) => omissionReason(o) }]} />
</Section>}
```
The existing test's `findByText(/1 SKU not forecast/i)` now matches the Section heading.

The "No forecast to display" empty block becomes
`<UnavailableState title="No forecast to display" reason="Import sufficient sales history, then use Refresh forecast to generate a real forecast." />`.
Replace the `rose-*` hand-built `runError` alert with
`<ErrorState title="Saved forecast could not be loaded" message={runError} />` (no retry: the "Retry forecast" button above it stays and keeps its name).

- [ ] **Step 4: Run tests** — `npx vitest run src/pages/Forecasts.test.tsx && npx tsc --noEmit` → PASS (all existing + 7 new).

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(forecasts): horizon, location and omission views on the kit; run details drawer" -- src/pages/Forecasts.tsx src/pages/Forecasts.test.tsx
```

---

### Task 9: AverageSalesProjection onto the kit

Problems fixed: raw select and button styled as inputs; a hand-built table;
three `Card`s as KPIs with no provenance; `PageLoader` for in-place loads.

**Files:**
- Modify: `frontend/src/components/charts/AverageSalesProjection.tsx`
- Modify: `frontend/src/components/charts/AverageSalesProjection.test.tsx` (exists — append, do not overwrite)

**Interfaces:**
- Consumes: `PageHeader`, `FilterBar`, `Select`, `Input`, `Button`, `MetricTile`, `Section`, `Table`, `QueryBoundary`, `LoadingState`.

- [ ] **Step 1: Write the failing test**

```tsx
// src/components/charts/AverageSalesProjection.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
const get = vi.hoisted(() => vi.fn());
vi.mock("@/api/periodProjection", () => ({ periodProjectionApi: { get } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { AverageSalesProjection } from "./AverageSalesProjection";

const data = { status: "available", eligible_skus: 1, catalogue_skus: 2, missing_skus: 1, unsupported_skus: 0, source_periods: [], limitations: [],
  projected_units: 12.5, projection_start: "2026-10-26", projection_end: "2027-01-18", filtered_skus: 1,
  rows: [{ sku_id: "s1", sku_code: "K-1", product_name: "Kurti", reported_units: 30, days: 30, weekly_units: 7, projected_units: 84, available_units: null, estimated_cover_days: null, locations: [] }] };

it("labels the projection as an estimate and keeps unknown stock unavailable", async () => {
  get.mockResolvedValue(data);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AverageSalesProjection /></QueryClientProvider>);
  expect(await screen.findByRole("heading", { level: 1, name: "Average-sales projection" })).toBeInTheDocument();
  expect(screen.getByText("Estimated")).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "SKU estimates" })).toBeInTheDocument();
  expect(screen.getAllByText("Unavailable").length).toBe(2);
  expect(screen.getByRole("combobox", { name: "Projection horizon" })).toHaveValue("12");
});
```
(If `PeriodProjection` row fields differ, copy the shape from `src/api/periodProjection.ts`.)

- [ ] **Step 2: Run to verify it fails** — FAIL (no "Estimated", no named table).

- [ ] **Step 3: Implement**

```tsx
// keep: imports of useState/useQuery/periodProjectionApi/useWorkspaceIndustry/useAuthStore, `number`, `date`
const number = (n: number | null) => n == null ? "Unavailable" : n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function AverageSalesProjection() {
  /* state + query unchanged */
  type Row = NonNullable<typeof query.data>["rows"][number];
  const columns: Column<Row>[] = [
    { key: "sku", header: "Product / SKU", priority: "primary", render: (row) => <>
      <p className="font-medium text-content">{row.product_name}</p><p className="mt-0.5 font-mono text-xs text-content-muted">{row.sku_code}</p>
      <p className="mt-1 text-xs text-content-muted">{number(row.reported_units)} reported units / {row.days} days</p>
      {row.locations.length > 0 && <details className="mt-1"><summary className="focus-ring cursor-pointer rounded py-1 text-xs font-medium text-accent">Store estimates</summary>
        {row.locations.map(loc => <div key={loc.location} className="mt-2 border-l-2 border-line pl-3 text-xs text-content-muted"><p className="font-medium text-content">{loc.location}</p>
          <p className="mt-1">Units / week: {number(loc.weekly_units)} · Projected units: {number(loc.projected_units)}</p><p className="mt-1">Stock: {number(loc.available_units)} · Est. cover days: {number(loc.estimated_cover_days)}</p></div>)}
      </details>}</> },
    { key: "weekly", header: "Units / week", align: "right", sortValue: (r) => r.weekly_units, render: (r) => number(r.weekly_units) },
    { key: "projected", header: `${horizon}-week units`, align: "right", priority: "secondary", sortValue: (r) => r.projected_units, render: (r) => number(r.projected_units) },
    { key: "stock", header: "Stock", align: "right", sortValue: (r) => r.available_units, render: (r) => number(r.available_units) },
    { key: "cover", header: "Est. cover days", align: "right", sortValue: (r) => r.estimated_cover_days, render: (r) => number(r.estimated_cover_days) },
  ];
  return <div className="space-y-6">
    <PageHeader eyebrow="Forecasts · Report-based estimate" title="Average-sales projection"
      description="A constant daily rate from reported period sales. This estimate does not measure seasonal changes, recent trends, or demand hidden by stockouts." />
    <FilterBar label="Projection filters" filters={<>
      <Select label="Projection horizon" aria-label="Projection horizon" className="w-40" value={String(horizon)} onChange={e => { setHorizon(Number(e.target.value)); setOffset(0); }}
        options={[4, 8, 12, 26, 52].map(w => ({ value: String(w), label: `${w} weeks` }))} />
      <div className="min-w-48 flex-1"><Input type="search" label="Search projected SKUs" aria-label="Search projected SKUs" value={search} onChange={e => { setSearch(e.target.value); setOffset(0); }} placeholder="SKU code or product" /></div>
    </>} actions={<Button variant="secondary" onClick={() => void query.refetch()} loading={query.isFetching}>Refresh projection</Button>} />
    <QueryBoundary query={query} loading={<LoadingState variant="table" rows={6} label="Loading projection" />} errorTitle="Projection could not be loaded" retryLabel="Retry projection">
      {(data) => <>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricTile label="Projected units" provenance="estimated" value={data.projected_units == null ? null : number(data.projected_units)} hint="Eligible SKUs matching the current search" />
          <MetricTile label="Projection window" provenance="estimated" value={<span className="text-lg">{date(data.projection_start)}–{date(data.projection_end)}</span>} />
          <MetricTile label="Method" provenance="estimated" value={<span className="text-base font-medium">Average rate</span>} hint="Reported units ÷ source days × future days. Point estimate only." />
        </div>
        <Section title="Coverage and assumptions">
          <p className="t-card">{number(data.eligible_skus)} of {number(data.catalogue_skus)} catalogue SKUs have a usable reported average.</p>
          <p className="t-body mt-2">{number(data.missing_skus)} have no matching period sales; {number(data.unsupported_skus)} have unsupported, nonpositive or stale totals. These SKUs are excluded.</p>
          {data.source_periods.map(p => <p key={`${p.source}:${p.start}:${p.end}`} className="t-body mt-2">{p.source} · {date(p.start)}–{date(p.end)} · {p.days} days</p>)}
          {data.limitations.length > 0 && <ul className="t-body mt-3 list-disc space-y-1.5 pl-5">{data.limitations.map(line => <li key={line}>{line}</li>)}</ul>}
        </Section>
        <Section title="SKU estimates" description="Fractional units are planning averages. Stock cover pools locations; open store estimates for local coverage.">
          <Table caption="SKU estimates" mobile="cards" rowKey={(r) => r.sku_id} columns={columns} data={data.rows}
            empty={<p className="t-body py-6 text-center">No eligible SKUs match this selection. Missing sales are not evidence of zero demand.</p>} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-content-muted">
            <span>{data.filtered_skus ? `${offset + 1}–${Math.min(offset + 25, data.filtered_skus)} of ${number(data.filtered_skus)} eligible SKUs` : "No matching eligible SKUs"}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" aria-label="Previous projection page" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</Button>
              <Button variant="secondary" size="sm" aria-label="Next projection page" disabled={offset + 25 >= data.filtered_skus || query.isFetching} onClick={() => setOffset(offset + 25)}>Next</Button>
            </div>
          </div>
        </Section>
      </>}
    </QueryBoundary>
  </div>;
}
```
Imports: `PageHeader`, `FilterBar`, `Select`, `Input`, `Button`, `MetricTile`, `Section`, `Table`/`Column`, `QueryBoundary`/`LoadingState`. Drop `Card`, `PageLoader`, the `input` class constant.
The old error copy "no zero-demand result has been inferred" moves into `QueryBoundary`'s error message: pass `errorTitle="Projection could not be loaded"`; the ErrorState message comes from the error. That sentence is not asserted by any test; keep it by rendering, above the `QueryBoundary`, `{query.isError && <p className="t-body">No zero-demand result has been inferred.</p>}`.
`MetricTile` value for "Projected units" is `null`-aware. Note: in the test fixture two cells are `null` → two "Unavailable".

- [ ] **Step 4: Run tests** — `npx vitest run src/components/charts/AverageSalesProjection.test.tsx src/pages/Forecasts.test.tsx && npx tsc --noEmit` → PASS.

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(forecasts): average-sales projection on the kit with estimated provenance" -- src/components/charts/AverageSalesProjection.tsx src/components/charts/AverageSalesProjection.test.tsx
```

---

### Task 10: HybridForecasts and ScenarioBands onto the kit

Problems fixed: purple (`rgba(124,58,237,0.07)`, `accent-violet-600`,
`border-t-violet-500`) violates the palette; emoji used as icons; a local
inline-SVG `ArrowRight` violates the icon rule; bouncing/pulsing decoration;
a bespoke tooltip in `ScenarioBands`; the scenario totals are not marked as
forecasts; the busy state has no live region.

**Files:**
- Modify: `frontend/src/pages/HybridForecasts.tsx`
- Modify: `frontend/src/components/charts/ScenarioBands.tsx`
- Modify: `frontend/src/pages/HybridForecasts.test.tsx`

**Interfaces:**
- Consumes: `PageHeader`, `FilterBar`, `Input`, `Button`, `MetricTile` (provenance `"forecast"`), `Section`, `ChartFrame`, `ChartTooltip`, `ChartLegend`, `AXIS_PROPS`, `GRID_PROPS`, `UnavailableState`.
- Produces: `export const SCENARIO_TOOLTIP_SERIES: TooltipSeries[]` from `ScenarioBands.tsx`.

- [ ] **Step 1: Write the failing tests** — append to `HybridForecasts.test.tsx`:

```tsx
import { within } from "@testing-library/react";
import { SCENARIO_TOOLTIP_SERIES } from "@/components/charts/ScenarioBands";

it("groups run controls in a labelled filter bar and states the run stage politely", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HybridForecastsPage /></MemoryRouter></QueryClientProvider>);
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  expect(within(controls).getByRole("spinbutton", { name: "Forecast horizon (weeks)" })).toHaveValue(12);
  expect(within(controls).getByRole("button", { name: "Run scenario" })).toBeInTheDocument();
  expect(screen.getByText("No hybrid projections yet")).toBeInTheDocument();
});

it("scenario tooltip orders scenario, baseline, then the range", () => {
  expect(SCENARIO_TOOLTIP_SERIES.map((s) => s.kind)).toEqual(["expected", "other", "range"]);
});
```

- [ ] **Step 2: Run to verify they fail** — FAIL.

- [ ] **Step 3: Implement `ScenarioBands.tsx`**

```tsx
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { useMemo } from "react";
import { format, parseISO } from "date-fns";
import type { HybridForecastSeries } from "@/types/api";
import { AXIS_PROPS, ChartTooltip, GRID_PROPS, formatCompact, type TooltipSeries } from "@/components/charts/kit";

export const SCENARIO_TOOLTIP_SERIES: TooltipSeries[] = [
  { key: "p50", label: "Scenario demand", kind: "expected" },
  { key: "baseline", label: "Baseline", kind: "other" },
  { key: "band", label: "Scenario range (P10–P90)", kind: "range" },
];

interface Props { series: HybridForecastSeries; accent?: string; height?: number; showBaseline?: boolean }

export const ScenarioBands = ({ series, accent = "var(--chart-forecast)", height = 340, showBaseline = true }: Props) => {
  const data = useMemo(() => series.ds.map((d, i) => ({ date: d, p50: series.p50[i], baseline: series.baseline_p50[i] ?? null, band: [series.p10[i], series.p90[i]] })), [series]);
  const tooltipSeries = showBaseline ? SCENARIO_TOOLTIP_SERIES : SCENARIO_TOOLTIP_SERIES.filter((s) => s.key !== "baseline");
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="date" {...AXIS_PROPS} tickFormatter={(d) => format(parseISO(d), "MMM d")} minTickGap={28} />
        <YAxis {...AXIS_PROPS} width={44} tickFormatter={(v) => formatCompact(v)} />
        <Tooltip content={<ChartTooltip series={tooltipSeries} labelFormatter={(d) => format(parseISO(d), "MMM d, yyyy")} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
        <Area type="linear" dataKey="band" stroke="none" fill={accent} fillOpacity={0.12} isAnimationActive={false} />
        {showBaseline && <Line type="linear" dataKey="baseline" stroke="var(--text-subtle)" strokeWidth={1.5} strokeDasharray="2 3" dot={false} isAnimationActive={false} />}
        <Line type="linear" dataKey="p50" stroke={accent} strokeWidth={2} strokeDasharray="6 5" strokeLinecap="round" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
};
```
(`type="monotone"` → `"linear"`: monotone smoothing invents values between weeks; the forecast chart contract is linear.)

- [ ] **Step 4: Implement `HybridForecasts.tsx`** — keep every hook, effect,
`finishRun`, `busy`, `STAGE_LABEL` and the 40s stale-queue timer unchanged.
Delete `SCENARIO_COLOR` and the local `ArrowRight`; import `ArrowRight` from
`@/components/ui/icons`. Replace the returned JSX with:

```tsx
<div className="space-y-6" data-industry={industry}>
  <PageHeader eyebrow={<><Sparkles size={14} aria-hidden="true" /> Trend-fused scenario</>} title="Hybrid Forecasts"
    description="Scenario only: recent signals adjust the historical baseline using hand-set assumptions. These changes have not been validated to improve accuracy and do not generate shortage alerts." />
  <ForecastExplainer />

  <Section title="Trend scenario setup" description="Explore assumed changes to the baseline. Use validated forecasts and current stock for ordering decisions.">
    <FilterBar label="Scenario run controls" filters={<>
      <div className="w-44"><Input type="number" min={1} max={52} label="Forecast horizon (weeks)" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} /></div>
      <div><p className="t-label mb-1.5">Industry scope</p><p className="flex h-10 items-center rounded-lg border border-line bg-surface-2 px-3 text-sm capitalize text-content">{industry}</p></div>
      <label className="flex h-10 cursor-not-allowed items-center gap-2 text-sm text-content-muted">
        <input type="checkbox" checked={false} disabled title="Operational alerts are disabled for unvalidated scenarios" className="h-4 w-4 rounded border-line-strong accent-[var(--accent)]" />
        Generate shortage alerts
      </label>
    </>} actions={<Button icon={<Play size={14} aria-hidden="true" />} loading={busy} onClick={() => start.mutate()}>Run scenario</Button>} />
  </Section>

  {busy && (
    <div role="status" aria-live="polite" className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
      <div className="flex items-center gap-3"><RefreshCw size={16} aria-hidden="true" className="animate-spin text-accent" /><p className="t-card">{STAGE_LABEL[stage ?? "queued"] ?? "Preparing scenario…"}</p></div>
      <ol className="mt-4 grid grid-cols-6 gap-1" aria-hidden="true">
        {Object.keys(STAGE_LABEL).map((k, i) => <li key={k} className={clsx("h-1.5 rounded-full", i <= Object.keys(STAGE_LABEL).indexOf(stage ?? "queued") ? "bg-[var(--accent)]" : "bg-surface-3")} />)}
      </ol>
      <p className="t-body mt-3">Running in the background — this can take up to a minute. You can keep working; results appear here automatically.</p>
      {staleQueue && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5">
          <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
          <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">Still queued after 40s — the background forecast worker may not be running. Start it alongside the API:{" "}
            <code className="rounded bg-surface-2 px-1 font-mono">python -m arq app.workers.forecast_worker.WorkerSettings</code></p>
        </div>
      )}
    </div>
  )}

  {result && !busy && (<>
    <ForecastChangeExplanation explanation={result.explanation} sampleCount={result.trend.sample_count} dataSource={result.data_source} />
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
      <TrendPanel score={result.trend} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:col-span-3">
        {(["pessimistic", "base", "optimistic"] as const).map((key) => {
          const s = result.scenarios[key];
          if (!s) return null;
          const Icon = key === "pessimistic" ? TrendingDown : key === "optimistic" ? TrendingUp : Sparkles;
          return <MetricTile key={key} label={s.label} provenance="forecast" icon={<Icon size={16} aria-hidden="true" />}
            tone={key === "pessimistic" ? "warning" : key === "optimistic" ? "success" : "default"}
            value={fmtCompact(Math.round(s.horizon_total))} unit="units"
            hint={<><span className="block">Combined across SKUs · {horizon} weeks</span><span className="mt-2 block italic">“{s.narrative}”</span></>} />;
        })}
      </div>
    </div>
    <Section title="Scenario by SKU" description={`First ${visibleSeries.length} of ${result.series.length} SKUs. Bands are scenario ranges; their coverage is unvalidated.`}
      actions={<ChartLegend items={[{ label: "Scenario demand", color: "var(--chart-forecast)", style: "dashed" }, { label: "Baseline", color: "var(--text-subtle)", style: "dashed" }, { label: "Scenario range", color: "var(--chart-forecast)", style: "band" }]} />}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {visibleSeries.map((s) => (
          <ChartFrame key={s.sku_id} title={<span className="font-mono">{s.sku_code ?? s.sku_id.slice(0, 12)}</span>} description="Low, median and high scenario" height={220}>
            <ScenarioBands series={s} accent={accent} height={220} />
          </ChartFrame>
        ))}
      </div>
    </Section>
    {result.alerts_generated > 0 && (
      <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-content"><strong className="font-medium">{result.alerts_generated} {result.alerts_generated === 1 ? "alert" : "alerts"} raised.</strong> Planners should check Shortage Alerts.</p>
        <Link to="/workspace/alerts" className="focus-ring inline-flex items-center gap-1.5 rounded text-sm font-medium text-accent">Open shortage alerts<ArrowRight size={14} aria-hidden="true" /></Link>
      </div>
    )}
  </>)}

  {!result && !busy && (
    <UnavailableState title="No hybrid projections yet"
      reason="Explore how assumed signal adjustments change the baseline: P10/P50/P90 bands, signal adjustment and scenario review. These scenarios have not demonstrated improved forecast accuracy." />
  )}
</div>
```
Imports to add: `PageHeader`, `FilterBar`, `MetricTile`, `Section`, `UnavailableState`, `ChartFrame`, `ChartLegend`, `ArrowRight`, `RefreshCw`. Drop `Card`, `Badge`. Check `ArrowRight` and `RefreshCw` exist in `icons.tsx` (both do today; `ArrowRight` appears twice).
The existing test still holds: `/Scenario only/` (description), the disabled checkbox named "Generate shortage alerts", and the "Run scenario" button.
`Input`'s `label` prop wires `htmlFor`, so the spinbutton is named "Forecast horizon (weeks)".

- [ ] **Step 5: Run tests** — `npx vitest run src/pages/HybridForecasts.test.tsx src/components && npx tsc --noEmit` → PASS.

- [ ] **Step 6: Grep the guardrails**

Run: `grep -nE "violet|purple|rgba\(|#[0-9a-fA-F]{3,6}\b|<svg|📊|📡|📋|animate-(bounce|pulse)" src/pages/HybridForecasts.tsx src/components/charts/ScenarioBands.tsx src/pages/Forecasts.tsx src/pages/SalesAnalytics.tsx src/pages/LiveSales.tsx src/components/charts/AverageSalesProjection.tsx src/components/charts/ForecastChart.tsx`
Expected: no output.

- [ ] **Step 7: Commit**

```bash
git commit -m "feat(forecasts): Hybrid Forecasts on the kit; scenario charts use the forecast contract" -- src/pages/HybridForecasts.tsx src/pages/HybridForecasts.test.tsx src/components/charts/ScenarioBands.tsx
```

---

### Task 11: Verify groups 1–2 in the browser and record captures

Covers spec §5 per-group verification and carry-forward 3.

**Files:**
- Create: `docs/audit/2026-10-29-premium-minimal-pass-2/` captures (`<screen>-<width>-<theme>.png`)
- Create: `docs/audit/2026-10-29-premium-minimal-pass-2/plan-2-verification.md`

- [ ] **Step 1: Full suite and static checks**

Run: `npx tsc --noEmit && npx vitest run && npm run lint && npm run build`
Expected: tsc clean; all tests pass (baseline 431 plus this plan's new tests); lint has no new errors versus `0cfd014` (compare `npm run lint 2>&1 | tail -3` on both); build succeeds — record the main chunk size from the build output.

- [ ] **Step 2: Harness captures**

With the preview server `sanket-frontend` running, for each `screen` in
`SalesAnalytics`, `LiveSales`, `Forecasts`, `HybridForecasts`, open
`http://localhost:5173/e2e/review.html?screen=<screen>&fixture=planning` and
`…?screen=<screen>` (no fixture → every request 503s, the honest unavailable
path). At widths 390, 768, 1280, 1672 and in light and dark, capture a
screenshot and evaluate `document.documentElement.scrollWidth <= innerWidth`.
Expected: `true` at every width; SalesAnalytics without a fixture shows the
page heading and "Client reports unavailable" with "Retry reports".

- [ ] **Step 3: Carry-forward 3 checks** (in the same harness)

- DataTable sticky header under `maxHeight`: SalesAnalytics → "See exact sales history", scroll the table region; the header row stays visible (`getBoundingClientRect().top` of `thead` constant while scrolling).
- FilterBar `-m-1 p-1`: at 390px the Sales FilterBar scrolls inside its own bounds; focus rings on its controls are not clipped.
- Control heights: `Select` md and `Input` compute 40px (`getComputedStyle(el).height`), matching DESIGN.md.
- `.t-table` computes `font-size: 13px` on the sales history table.

Record each result (pass/fail with the measured value) in `plan-2-verification.md`. Any failure: stop, use superpowers:systematic-debugging, fix in the owning task's file, re-run Step 1.

- [ ] **Step 4: Playwright design specs**

Run: `npx playwright test e2e/sales-analytics-design.spec.ts e2e/premium-minimal.spec.ts e2e/forecast.spec.ts`
Expected: PASS. If `forecast.spec.ts` queries a role this plan changed (button → radio), update the query with the same name and assertion, and note it in the verification file.

- [ ] **Step 5: Commit**

```bash
git add docs/audit/2026-10-29-premium-minimal-pass-2
git commit -m "docs(audit): Plan 2 verification — sales and forecasts groups" -- docs/audit/2026-10-29-premium-minimal-pass-2
```

**Not verified by this plan:** live Shopify feed, real WebSocket stage events
from a running forecast worker, Excel/CSV export downloads, and the delete-all
sales mutation against real data.
