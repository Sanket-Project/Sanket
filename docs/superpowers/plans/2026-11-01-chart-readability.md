# Chart Readability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Sales over time, Forecast demand and Sales by branch/location readable in every chart type: plain headline, key numbers, labels on the plot, clear tooltip.

**Architecture:** Pure calculations live in `chartInsights.ts`; a small `ChartStats` component renders the key numbers. The Sales plot moves out of the page into `SalesTrendPlot`, so it can be tested alone. `ForecastChart` and `BranchSales` are edited in place.

**Tech Stack:** React, TypeScript, Tailwind, Recharts 2.15.4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-01-chart-readability-design.md`

## Global Constraints

- Frontend only. No API, schema or dependency changes.
- Icons come only from `frontend/src/components/ui/icons.tsx`.
- Colours come from CSS tokens (`--chart-*`, `--accent`, `--border-strong`), never hex.
- Null buckets stay gaps. Observed zeros stay zeros. A figure that cannot be calculated honestly is left out.
- Forecast ranges are "model estimates". Never sum P10 or P90 across weeks.
- **Do not commit implementation files.** `BranchSales.tsx`, `ForecastChart.tsx`, `SalesAnalytics.tsx`, `DESIGN.md`, their tests and the whole chart-type picker are the user's uncommitted work. A pathspec commit would bundle it into these changes. Leave all implementation changes in the working tree. Never run `git add -A`, `git commit -a`, `git stash` or `git reset`.
- Run every command from `frontend/`.

---

### Task 1: Shared calculations and key-numbers row

**Files:**
- Create: `frontend/src/components/charts/chartInsights.ts`
- Create: `frontend/src/components/charts/chartInsights.test.ts`
- Create: `frontend/src/components/charts/kit/ChartStats.tsx`
- Modify: `frontend/src/components/charts/kit/index.ts`
- Modify: `frontend/src/components/charts/kit/ChartKit.test.tsx`
- Modify: `frontend/DESIGN.md` (the "A chart" row in the component table)

**Interfaces:**
- Produces: `seriesStats(points: StatPoint[]): SeriesStats | null`, `percentFromAverage(value: number, average: number): number | null`, `describeVsAverage(percent: number): string`, types `StatPoint`, `SeriesStats`
- Produces: `ChartStats({ items: ChartStat[] })`, type `ChartStat = { label: ReactNode; value: ReactNode; note?: ReactNode }`

- [ ] **Step 1: Write the failing tests**

`chartInsights.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { describeVsAverage, percentFromAverage, seriesStats } from "./chartInsights";

const points = (...values: (number | null)[]) => values.map((value, index) => ({ key: `p${index}`, value }));

describe("seriesStats", () => {
  it("returns null when nothing was recorded", () => {
    expect(seriesStats(points(null, null))).toBeNull();
    expect(seriesStats([])).toBeNull();
  });
  it("skips gaps but counts observed zeros", () => {
    const stats = seriesStats(points(10, null, 0, 20))!;
    expect(stats.total).toBe(30);
    expect(stats.count).toBe(3);
    expect(stats.average).toBe(10);
    expect(stats.lowest).toEqual({ key: "p2", value: 0 });
    expect(stats.highest).toEqual({ key: "p3", value: 20 });
    expect(stats.latest).toEqual({ key: "p3", value: 20 });
  });
  it("gives no highest or lowest with fewer than three values", () => {
    const stats = seriesStats(points(10, 20))!;
    expect(stats.highest).toBeNull();
    expect(stats.lowest).toBeNull();
  });
  it("gives no highest or lowest when every value is the same", () => {
    expect(seriesStats(points(5, 5, 5))!.highest).toBeNull();
  });
  it("breaks ties towards the most recent point", () => {
    const stats = seriesStats(points(9, 1, 9, 1))!;
    expect(stats.highest!.key).toBe("p2");
    expect(stats.lowest!.key).toBe("p3");
  });
});

describe("percentFromAverage", () => {
  it("is null when the average is zero", () => expect(percentFromAverage(5, 0)).toBeNull());
  it("is signed", () => {
    expect(percentFromAverage(120, 100)).toBe(20);
    expect(percentFromAverage(75, 100)).toBe(-25);
  });
});

describe("describeVsAverage", () => {
  it("speaks plainly", () => {
    expect(describeVsAverage(20)).toBe("20% above average");
    expect(describeVsAverage(-25.4)).toBe("25% below average");
    expect(describeVsAverage(0.2)).toBe("About average");
  });
});
```

Add to `ChartKit.test.tsx` (extend the existing `@/components/charts/kit` or `./` import to include `ChartStats`, and match its existing `render`/`screen` imports):

```tsx
it("lists each key number with its label and note", () => {
  render(<ChartStats items={[{ label: "Total", value: "₹100", note: "Before returns" }, { label: "Average", value: "₹25" }]} />);
  expect(screen.getByText("Total")).toBeVisible();
  expect(screen.getByText("₹100")).toBeVisible();
  expect(screen.getByText("Before returns")).toBeVisible();
  expect(screen.getByText("₹25")).toBeVisible();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/charts/chartInsights.test.ts src/components/charts/kit/ChartKit.test.tsx`
Expected: FAIL, cannot resolve `./chartInsights` and `ChartStats` is not exported.

- [ ] **Step 3: Implement**

`chartInsights.ts`:

```ts
export interface StatPoint { key: string; value: number | null }
type Observed = { key: string; value: number };
export interface SeriesStats {
  total: number;
  count: number;
  average: number;
  /** Null with fewer than three values, or when every value is the same. */
  highest: Observed | null;
  lowest: Observed | null;
  latest: Observed;
}

/** Null values are gaps, not zero sales, so they are left out of every figure. */
export function seriesStats(points: StatPoint[]): SeriesStats | null {
  const observed = points.filter((point): point is Observed => point.value !== null);
  if (!observed.length) return null;
  const total = observed.reduce((sum, point) => sum + point.value, 0);
  // `>=` and `<=` let the most recent point win a tie.
  const highest = observed.reduce((best, point) => point.value >= best.value ? point : best);
  const lowest = observed.reduce((best, point) => point.value <= best.value ? point : best);
  const hasExtremes = observed.length >= 3 && highest.value !== lowest.value;
  return {
    total, count: observed.length, average: total / observed.length,
    highest: hasExtremes ? highest : null, lowest: hasExtremes ? lowest : null,
    latest: observed[observed.length - 1],
  };
}

export const percentFromAverage = (value: number, average: number): number | null =>
  average === 0 ? null : (value - average) / average * 100;

export function describeVsAverage(percent: number): string {
  const rounded = Math.round(Math.abs(percent));
  if (rounded === 0) return "About average";
  return `${rounded}% ${percent > 0 ? "above" : "below"} average`;
}
```

`kit/ChartStats.tsx`:

```tsx
// src/components/charts/kit/ChartStats.tsx
import type { ReactNode } from "react";

export type ChartStat = { label: ReactNode; value: ReactNode; note?: ReactNode };

/** The figures that explain a chart, readable without hovering. */
export const ChartStats = ({ items }: { items: ChartStat[] }) => (
  <dl className="flex flex-wrap gap-x-8 gap-y-3">
    {items.map((item, index) => (
      <div key={index} className="min-w-0">
        <dt className="text-xs text-content-muted">{item.label}</dt>
        <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-content">{item.value}</dd>
        {item.note && <dd className="mt-0.5 text-xs text-content-muted">{item.note}</dd>}
      </div>
    ))}
  </dl>
);
```

In `kit/index.ts` add:

```ts
export { ChartStats, type ChartStat } from "./ChartStats";
```

In `DESIGN.md`, add `ChartStats` to the list of kit components in the "A chart" row.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/charts/chartInsights.test.ts src/components/charts/kit/ChartKit.test.tsx`
Expected: PASS.

---

### Task 2: `SalesTrendPlot`

**Files:**
- Create: `frontend/src/components/sales/SalesTrendPlot.tsx`
- Create: `frontend/src/components/sales/SalesTrendPlot.test.tsx`

**Interfaces:**
- Consumes: `seriesStats`, `percentFromAverage`, `describeVsAverage` (Task 1)
- Produces: `SalesTrendPlot(props: SalesTrendPlotProps)` with `chartType: "line" | "area" | "bar"`, `points: StatPoint[]` (completed periods, `key` is the bucket), `partial: { key: string; value: number } | null`, `height: number`, `seriesLabel: string`, `ariaLabel: string`, `formatValue(value: number): string`, `formatAxisValue(value: number): string`, `formatTick(bucket: string): string`, `formatDate(bucket: string): string`

- [ ] **Step 1: Write the failing test**

Recharts draws nothing in jsdom because the container measures zero, so the test gives the chart a fixed size.

```tsx
import { cloneElement, type ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SalesTrendPlot } from "./SalesTrendPlot";

vi.mock("recharts", async importOriginal => ({
  ...await importOriginal<typeof import("recharts")>(),
  ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 700, height: 320 } as object),
}));

const points = [
  { key: "2026-07-01", value: 100 }, { key: "2026-08-01", value: 300 }, { key: "2026-09-01", value: 200 },
];
const plot = (over: Partial<Parameters<typeof SalesTrendPlot>[0]> = {}) => render(<SalesTrendPlot chartType="line" points={points} partial={null} height={320}
  seriesLabel="Sales before returns" ariaLabel="line chart" formatValue={value => `₹${value}`} formatAxisValue={value => `₹${value}`}
  formatTick={value => value.slice(5, 7)} formatDate={value => value} {...over} />);

describe("SalesTrendPlot", () => {
  it("labels the average, highest and lowest on the plot", () => {
    const { container } = plot();
    expect(container).toHaveTextContent("Average ₹200");
    expect(container).toHaveTextContent("Highest ₹300");
    expect(container).toHaveTextContent("Lowest ₹100");
  });
  it("shows the unfinished period as so far and keeps it out of the average", () => {
    const { container } = plot({ partial: { key: "2026-10-01", value: 900 } });
    expect(container).toHaveTextContent("So far");
    expect(container).toHaveTextContent("Average ₹200");
    expect(container).toHaveTextContent("Highest ₹300");
  });
  it("writes values on bars when they fit", () => {
    const { container } = plot({ chartType: "bar" });
    expect(container.querySelector(".recharts-label-list")).toHaveTextContent("₹300");
  });
  it("leaves bar values out when there are too many bars", () => {
    const many = Array.from({ length: 13 }, (_, index) => ({ key: `2026-01-${String(index + 1).padStart(2, "0")}`, value: index + 1 }));
    const { container } = plot({ chartType: "bar", points: many });
    expect(container.querySelector(".recharts-label-list")).toBeNull();
  });
  it("names the chart for assistive technology", () => {
    plot();
    expect(screen.getByRole("img", { name: "line chart" })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/components/sales/SalesTrendPlot.test.tsx`
Expected: FAIL, cannot resolve `./SalesTrendPlot`.

- [ ] **Step 3: Implement**

```tsx
import { useId, useMemo } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_PROPS, ChartTooltip, GRID_PROPS } from "@/components/charts/kit";
import { describeVsAverage, percentFromAverage, seriesStats, type StatPoint } from "@/components/charts/chartInsights";

/** Above this, bar values would overlap on a phone. */
const MAX_BAR_LABELS = 12;
const LABEL = { fill: "var(--text-muted)", fontSize: 11 };

interface SalesTrendPlotProps {
  chartType: "line" | "area" | "bar";
  /** Completed periods only. */
  points: StatPoint[];
  /** The period still being recorded. It never feeds the average, highest or lowest. */
  partial: { key: string; value: number } | null;
  height: number;
  seriesLabel: string;
  ariaLabel: string;
  formatValue: (value: number) => string;
  formatAxisValue: (value: number) => string;
  formatTick: (bucket: string) => string;
  formatDate: (bucket: string) => string;
}

export function SalesTrendPlot({ chartType, points, partial, height, seriesLabel, ariaLabel, formatValue, formatAxisValue, formatTick, formatDate }: SalesTrendPlotProps) {
  const gradientId = `sales-area-${useId().replace(/:/g, "")}`;
  const stats = useMemo(() => seriesStats(points), [points]);
  const data = useMemo(() => {
    const rows = points.map(point => ({
      bucket: point.key, value: point.value, partial: null as number | null,
      vsAverage: point.value === null || !stats ? null : percentFromAverage(point.value, stats.average),
    }));
    return partial ? [...rows, { bucket: partial.key, value: null, partial: partial.value, vsAverage: null }] : rows;
  }, [points, partial, stats]);
  const dot = data.length < 16 ? { r: 3.5, fill: "var(--accent)", strokeWidth: 0 } : false;
  const barLabels = chartType === "bar" && data.length <= MAX_BAR_LABELS;

  return <div role="img" aria-label={ariaLabel}>
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 28, right: 16, left: 8, bottom: 10 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-area)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--chart-area)" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="bucket" {...AXIS_PROPS} tickFormatter={formatTick} minTickGap={32} />
        <YAxis {...AXIS_PROPS} width={76} tickFormatter={value => formatAxisValue(value as number)} />
        <Tooltip content={<ChartTooltip labelFormatter={formatDate} series={[
          { key: "value", label: seriesLabel, kind: "actual", format: formatValue },
          { key: "partial", label: "So far (incomplete)", kind: "expected", format: formatValue },
          { key: "vsAverage", label: "Compared with average", kind: "other", format: describeVsAverage },
        ]} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
        {chartType === "bar" ? <>
          <Bar dataKey="value" stackId="sales" fill="var(--accent)" maxBarSize={48} radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {barLabels && <LabelList dataKey="value" position="top" fontSize={11} fill="var(--text-muted)" formatter={(value: number | null) => value == null ? "" : formatAxisValue(value)} />}
          </Bar>
          <Bar dataKey="partial" stackId="sales" fill="var(--accent)" fillOpacity={0.35} maxBarSize={48} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </> : <>
          {chartType === "line"
            ? <Line type="linear" dataKey="value" stroke="var(--accent)" strokeWidth={2.5} dot={dot} connectNulls={false} isAnimationActive={false} />
            : <Area type="linear" dataKey="value" stroke="var(--accent)" strokeWidth={2.5} fill={`url(#${gradientId})`} dot={dot} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />}
          <Line dataKey="partial" stroke="none" dot={{ r: 4.5, fill: "var(--surface)", stroke: "var(--accent)", strokeWidth: 2 }} legendType="none" isAnimationActive={false} />
        </>}
        {stats && <ReferenceLine y={stats.average} stroke="var(--border-strong)" strokeDasharray="4 4"
          label={{ ...LABEL, value: `Average ${formatValue(stats.average)}`, position: "insideBottomRight" }} />}
        {stats?.highest && !barLabels && <ReferenceDot x={stats.highest.key} y={stats.highest.value} r={4} fill="var(--accent)" stroke="var(--surface)"
          label={{ ...LABEL, value: `Highest ${formatValue(stats.highest.value)}`, position: "top" }} />}
        {stats?.lowest && !barLabels && <ReferenceDot x={stats.lowest.key} y={stats.lowest.value} r={4} fill="var(--accent)" stroke="var(--surface)"
          label={{ ...LABEL, value: `Lowest ${formatValue(stats.lowest.value)}`, position: "top" }} />}
        {partial && <ReferenceDot x={partial.key} y={partial.value} r={0} fill="none" stroke="none" label={{ ...LABEL, value: "So far", position: "top" }} />}
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}
```

With bar labels on, every bar already shows its value, so the highest and lowest dots would only repeat them.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/components/sales/SalesTrendPlot.test.tsx`
Expected: PASS. If Recharts names its label group differently from `.recharts-label-list`, inspect `container.innerHTML` and use the real class. Do not weaken the assertion.

---

### Task 3: Wire the Sales page

**Files:**
- Modify: `frontend/src/pages/SalesAnalytics.tsx`
- Modify: `frontend/src/pages/SalesAnalytics.test.tsx`

**Interfaces:**
- Consumes: `SalesTrendPlot` (Task 2), `seriesStats` (Task 1), `ChartStats`, `ChartStat` (Task 1)

- [ ] **Step 1: Write the failing tests**

Add to the `Sales Analytics overview` describe block:

```tsx
it("explains the trend with total, average, best and latest figures", async () => {
  api.timeseries.mockResolvedValue(trend({ series: [
    { bucket: "2026-07-01", units_sold: 1, gross_revenue: 500, transactions: 1 },
    { bucket: "2026-08-01", units_sold: 2, gross_revenue: 1000, transactions: 1 },
    { bucket: "2026-09-01", units_sold: 3, gross_revenue: 1500, transactions: 2 },
    { bucket: "2026-10-01", units_sold: 1, gross_revenue: 100, transactions: 1 },
  ] }));
  renderPage();
  const chart = await screen.findByRole("figure", { name: "Sales over time" });
  expect(await within(chart).findByText("Total sales")).toBeVisible();
  expect(within(chart).getByText("₹3,100")).toBeVisible();
  expect(within(chart).getByText("Average per month")).toBeVisible();
  expect(within(chart).getByText("₹1,000")).toBeVisible();
  expect(within(chart).getByText("Best month")).toBeVisible();
  expect(within(chart).getByText("1 Sep 2026")).toBeVisible();
});

it("falls back to the period total when there is no change to report", async () => {
  api.timeseries.mockResolvedValue(trend({ current_bucket: "2026-10-01", series: [
    { bucket: "2026-09-01", units_sold: 3, gross_revenue: 1500, transactions: 2 },
    { bucket: "2026-10-01", units_sold: 1, gross_revenue: 100, transactions: 1 },
  ] }));
  renderPage();
  const chart = await screen.findByRole("figure", { name: "Sales over time" });
  expect(await within(chart).findByText("₹1,600 in sales for this period.")).toBeVisible();
});

it("says the unfinished period is drawn faded and left out of the trend", async () => {
  api.timeseries.mockResolvedValue(trend());
  renderPage();
  expect(await screen.findByText(/The faded month is still being recorded/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/pages/SalesAnalytics.test.tsx`
Expected: the three new tests FAIL. Existing tests PASS.

- [ ] **Step 3: Implement**

Update the imports:

```tsx
import { ChartFrame, ChartStats, type ChartStat } from "@/components/charts/kit";
import { seriesStats } from "@/components/charts/chartInsights";
import { SalesTrendPlot } from "@/components/sales/SalesTrendPlot";
```

Remove the Recharts imports and `useId` if they are now unused, and remove `gradientId` (line 56). Keep any `recharts` import still used elsewhere in the page.

Replace `chartSummary` (lines 158-165) with:

```tsx
const trendPoints = chartData.map(point => ({ key: point.bucket, value: point[chartMetric] }));
const trendStats = seriesStats(trendPoints);
const periodTotal = chartMetric === "revenue" ? periodRevenue : periodUnits;
const fallbackHeadline = chartMetric === "revenue" ? `${money(periodTotal)} in sales for this period.` : `${money(periodTotal)} items sold in this period.`;
const summaryStats: ChartStat[] = [
  ...(seriesReady ? [{ label: chartMetric === "revenue" ? "Total sales" : "Total items sold", value: money(periodTotal) }] : []),
  ...(trendStats ? [{ label: `Average per ${granularity}`, value: money(trendStats.average) }] : []),
  ...(trendStats?.highest ? [{ label: `Best ${granularity}`, value: money(trendStats.highest.value), note: dateLabel(trendStats.highest.key) }] : []),
  { label: latest ? `Latest completed ${granularity} · ${dateLabel(latest.bucket)}` : "Completed-period comparison unavailable", value: after == null ? "Unavailable" : money(after) },
  ...(partial ? [{ label: `Current ${granularity} · incomplete`, value: partialValue == null ? "Unavailable" : money(partialValue), note: "Still being recorded; excluded from the trend comparison." }] : []),
];
const chartSummary = <div className="rounded-xl bg-surface-2 p-4">
  {(trend || seriesReady) && <p className="text-sm font-semibold leading-relaxed text-content">{trend ?? fallbackHeadline}</p>}
  <p className="mt-1 text-xs text-content-muted">{chartMetric === "revenue" ? "Sales before returns" : "Items sold"} · {period}</p>
  <div className="mt-3"><ChartStats items={summaryStats} /></div>
</div>;
```

Replace `plot` (lines 166-186) with:

```tsx
const plot = (height: number) => <SalesTrendPlot chartType={chartType} points={trendPoints} height={height}
  partial={partial && partialValue != null ? { key: partial.bucket, value: partialValue } : null}
  seriesLabel={chartMetric === "revenue" ? "Sales before returns" : "Items sold"}
  ariaLabel={`${chartType} chart: ${chartMetric === "revenue" ? "Sales amount" : "Items sold"} by ${granularity}. Exact values are in the sales history table below.`}
  formatValue={money} formatDate={dateLabel}
  formatAxisValue={value => chartMetric === "revenue" ? formatPrice(value, series?.currency, { compact: true }) : fmtNumber(value)}
  formatTick={value => format(parseISO(value), granularity === "month" ? "MMM yy" : "d MMM")} />;
```

Change `plot(320, "card")` to `plot(320)` and `plot(480, "wide")` to `plot(480)`.

Replace the note on line 218 with:

```tsx
<p className="text-xs text-content-muted">{partial ? `The faded ${granularity} is still being recorded, so it is left out of the average and the trend.` : "The chart uses recorded periods."} A zero means no sales were recorded after trading began; a gap means no history is available.</p>
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/pages/SalesAnalytics.test.tsx && npm run typecheck`
Expected: all PASS. If an existing test now finds duplicate text, make that query more specific instead of deleting the test.

---

### Task 4: Forecast demand

**Files:**
- Modify: `frontend/src/components/charts/forecastChartData.ts`
- Modify: `frontend/src/components/charts/ForecastChart.tsx`
- Modify: `frontend/src/components/charts/ForecastChart.test.tsx`
- Create: `frontend/src/components/charts/ForecastChart.plot.test.tsx`

**Interfaces:**
- Consumes: `percentFromAverage` (Task 1), `ChartStats`, `ChartStat` (Task 1)
- Produces: `forecastInsights(rows: ForecastRow[], history: HistoryPoint[]): ForecastInsights | null`, with `first: ForecastRow`, `expectedTotal: number`, `recentAverage: number | null`, `headline: string`

- [ ] **Step 1: Write the failing tests**

Add to `ForecastChart.test.tsx`, adding `forecastInsights` to the existing import from `forecastChartData`:

```tsx
describe("forecastInsights", () => {
  const history = [10, 20, 30, 40, 50].map((actual, index) => ({ date: `2026-09-${String(index + 1).padStart(2, "0")}`, actual }));
  it("is null without forecast rows", () => expect(forecastInsights([], history)).toBeNull());
  it("names the first forecast week and compares it with the last four recorded weeks", () => {
    const insights = forecastInsights([row("2026-11-02", 42), row("2026-10-26", 70)], history)!;
    expect(insights.first.forecast_date).toBe("2026-10-26");
    expect(insights.recentAverage).toBe(35);
    expect(insights.expectedTotal).toBe(112);
    expect(insights.headline).toBe("In the week of 26 Oct, we expect about 70 units, 100% more than the recent weekly average.");
  });
  it("ignores gaps in the recent average but counts zeros", () => {
    expect(forecastInsights([row("2026-10-26", 10)], [{ date: "2026-10-05", actual: null }, { date: "2026-10-12", actual: 0 }, { date: "2026-10-19", actual: 10 }])!.recentAverage).toBe(5);
  });
  it("makes no comparison without history", () => {
    const insights = forecastInsights([row("2026-10-26", 10)], [])!;
    expect(insights.recentAverage).toBeNull();
    expect(insights.headline).toBe("In the week of 26 Oct, we expect about 10 units.");
  });
  it("says when the estimate matches the recent average", () => {
    expect(forecastInsights([row("2026-10-26", 10)], [{ date: "2026-10-19", actual: 10 }])!.headline).toBe("In the week of 26 Oct, we expect about 10 units, about the same as the recent weekly average.");
  });
});
```

Add inside `describe("ForecastChart")`:

```tsx
it("leads with a headline and key numbers", () => {
  render(<ForecastChart rows={[row("2026-10-26", 10), row("2026-11-02", 30)]} history={[{ date: "2026-10-19", actual: 5 }]} />);
  expect(screen.getByText(/In the week of 26 Oct, we expect about 10 units/)).toBeVisible();
  expect(screen.getByText("Recent weekly average")).toBeVisible();
  expect(screen.getByText("Expected that week")).toBeVisible();
  expect(screen.getByText("Expected total")).toBeVisible();
  expect(screen.getByText("40 units")).toBeVisible();
  expect(screen.getByText("Likely range that week")).toBeVisible();
  expect(screen.getByText("8–12 units")).toBeVisible();
});
it("leaves out the recent average when there is no history", () => {
  render(<ForecastChart rows={[row("2026-10-26", 10)]} />);
  expect(screen.queryByText("Recent weekly average")).not.toBeInTheDocument();
});
it("keeps the headline but drops the key numbers when compact", () => {
  render(<ForecastChart rows={[row("2026-10-26", 10)]} compact />);
  expect(screen.getByText(/we expect about 10 units/)).toBeVisible();
  expect(screen.queryByText("Expected total")).not.toBeInTheDocument();
});
it("explains the range in plain words beside the chart", () => {
  render(<ForecastChart rows={[row("2026-10-26", 10)]} />);
  expect(screen.getByText(/Real sales can still land outside it/)).toBeVisible();
});
```

Create `ForecastChart.plot.test.tsx`:

```tsx
import { cloneElement, type ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForecastChart } from "./ForecastChart";

vi.mock("recharts", async importOriginal => ({
  ...await importOriginal<typeof import("recharts")>(),
  ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 700, height: 300 } as object),
}));

const rows = [{ sku_id: "a", forecast_date: "2026-10-26", p10: 8, p50: 10, p90: 12 }, { sku_id: "a", forecast_date: "2026-11-02", p10: 9, p50: 11, p90: 13 }];
const history = [{ date: "2026-10-12", actual: 6 }, { date: "2026-10-19", actual: 7 }];

describe("ForecastChart plot", () => {
  beforeEach(() => localStorage.clear());
  it("marks past and estimate on the plot", () => {
    const { container } = render(<ForecastChart rows={rows} history={history} />);
    expect(container.querySelector("[data-chart-type]")).toHaveTextContent("Past");
    expect(container.querySelector("[data-chart-type]")).toHaveTextContent("Estimate");
  });
  it("draws no past and estimate marker without history", () => {
    const { container } = render(<ForecastChart rows={rows} />);
    expect(container.querySelector("[data-chart-type]")).not.toHaveTextContent("Past");
  });
  it("swaps the shaded band for thin range lines in bar view", () => {
    const { container } = render(<ForecastChart rows={rows} history={history} />);
    expect(container.querySelector(".recharts-area")).not.toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Forecast chart type" }), { target: { value: "bar" } });
    expect(container.querySelector(".recharts-area")).toBeNull();
    expect(container.querySelector(".recharts-errorBars")).not.toBeNull();
    expect(screen.getByText(/thin lines show/)).toBeVisible();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/charts/ForecastChart.test.tsx src/components/charts/ForecastChart.plot.test.tsx`
Expected: FAIL on the new tests. `forecastInsights` is undefined and the labels are absent.

- [ ] **Step 3: Implement `forecastInsights`**

Add to `forecastChartData.ts`, importing `percentFromAverage` from `./chartInsights`:

```ts
export interface ForecastInsights {
  first: ForecastRow;
  expectedTotal: number;
  recentAverage: number | null;
  headline: string;
}

/** Weeks behind the "recent" average. Short enough to reflect current demand. */
const RECENT_WEEKS = 4;

/**
 * Names the first forecast week by date, because a stale forecast's first week
 * may not be next week. Only P50 is totalled: bounds do not add across weeks.
 */
export function forecastInsights(rows: ForecastRow[], history: HistoryPoint[]): ForecastInsights | null {
  if (!rows.length) return null;
  const ordered = [...rows].sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
  const first = ordered[0];
  const recent = [...history].sort((a, b) => a.date.localeCompare(b.date)).filter(point => point.actual !== null).slice(-RECENT_WEEKS);
  const recentAverage = recent.length ? recent.reduce((sum, point) => sum + point.actual!, 0) / recent.length : null;
  const change = recentAverage === null ? null : percentFromAverage(first.p50, recentAverage);
  const rounded = change === null ? null : Math.round(change);
  const comparison = rounded === null ? "" : rounded === 0 ? ", about the same as the recent weekly average"
    : `, ${Math.abs(rounded)}% ${rounded > 0 ? "more" : "less"} than the recent weekly average`;
  return {
    first, recentAverage,
    expectedTotal: rows.reduce((sum, row) => sum + row.p50, 0),
    headline: `In the week of ${format(parseISO(first.forecast_date), "d MMM")}, we expect about ${fmtNumber(first.p50)} units${comparison}.`,
  };
}
```

- [ ] **Step 4: Implement the chart changes**

In `ForecastChart.tsx`:

Add `ErrorBar` to the Recharts imports, import `forecastInsights` with the other `forecastChartData` imports, and import `ChartStats` from the kit.

Add `rangeError` to `ChartPoint` and to the returned row:

```tsx
rangeError: [number, number] | null;
```

```tsx
rangeError: forecast ? [forecast.p50 - forecast.p10, forecast.p90 - forecast.p50] : null,
```

After `summary`, add:

```tsx
const insights = useMemo(() => forecastInsights(rows, validHistory), [rows, validHistory]);
const isBar = chartType === "bar";
const units = (value: number) => `${fmtNumber(value)} units`;
```

Directly after the opening `<figure>` tag, add:

```tsx
{insights && <p className="mb-3 text-base font-semibold leading-relaxed text-content">{insights.headline}</p>}
{insights && !compact && <div className="mb-4"><ChartStats items={[
  ...(insights.recentAverage === null ? [] : [{ label: "Recent weekly average", value: units(insights.recentAverage), note: "Last four weeks with records" }]),
  { label: "Expected that week", value: units(insights.first.p50), note: `Week of ${dateText(insights.first.forecast_date)}` },
  { label: "Expected total", value: units(insights.expectedTotal), note: `Across ${rows.length} ${rows.length === 1 ? "week" : "weeks"}` },
  { label: "Likely range that week", value: `${fmtNumber(insights.first.p10)}–${fmtNumber(insights.first.p90)} units`, note: "Model estimate, not a guarantee" },
]} /></div>}
```

Render the band only outside Bar view:

```tsx
{!isBar && <Area type="linear" dataKey="band" stroke="none" fill={accent} fillOpacity={0.12} isAnimationActive={false} connectNulls />}
```

Give forecast bars range lines:

```tsx
<Bar dataKey="p50" name="Expected" fill={accent} maxBarSize={32} isAnimationActive={false}>
  <ErrorBar dataKey="rangeError" width={6} strokeWidth={1.5} stroke="var(--text-muted)" direction="y" />
</Bar>
```

Replace the single divider with two labels on one line:

```tsx
{hasActuals && forecastStart ? <>
  <ReferenceLine x={forecastStart} stroke="var(--border-strong)" strokeDasharray="3 4"
    label={{ value: "Past", position: "insideTopRight", fill: "var(--text-muted)", fontSize: 11 }} />
  <ReferenceLine x={forecastStart} stroke="none"
    label={{ value: "Estimate", position: "insideTopLeft", fill: "var(--text-muted)", fontSize: 11 }} />
</> : null}
```

After the plot's closing `</div>` and before the first `<details>`, add:

```tsx
{rows.length > 0 && <p className="mt-2 text-xs leading-relaxed text-content-muted">{isBar ? "The thin lines show" : "The shaded area shows"} the range the model thinks is likely. Real sales can still land outside it.</p>}
```

Change the disclosure summary to:

```tsx
<summary className="focus-ring cursor-pointer rounded py-1 font-medium text-content">{isBar ? "What does the range mean?" : "What does the shaded range mean?"}</summary>
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/components/charts/ForecastChart.test.tsx src/components/charts/ForecastChart.plot.test.tsx && npm run typecheck`
Expected: PASS. If `.recharts-errorBars` is the wrong class in 2.15.4, inspect the rendered markup and use the real class.

---

### Task 5: Branch and location sales

**Files:**
- Modify: `frontend/src/components/charts/BranchSales.tsx`
- Modify: `frontend/src/components/charts/BranchSales.test.tsx`

**Interfaces:**
- Consumes: `ChartStats`, `ChartStat` (Task 1)

- [ ] **Step 1: Write the failing tests**

In the first test, replace `expect(screen.getByText("75%")).toBeInTheDocument();` with:

```tsx
expect(screen.getByRole("list", { name: "Chart labels" })).toHaveTextContent("North · 75%");
```

Add:

```tsx
const many: BranchSalesRow[] = ["A", "B", "C", "D", "E", "F", "G"].map((name, index) => ({ name, amount: 70 - index * 10, units: 7 - index, currency: "INR" }));

it("leads with the top location, total and count", () => {
  render(<BranchSales rows={rows} period="This month" />);
  expect(screen.getByText("Top branch")).toBeVisible();
  expect(screen.getByText("75% of sales amount")).toBeVisible();
  expect(screen.getByText("Total sales amount")).toBeVisible();
  expect(screen.getByText("Branches")).toBeVisible();
});

it("shows each number once in pie view instead of repeating the ranked list", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(screen.queryByText("01")).not.toBeInTheDocument();
});

it("shows the total inside the donut", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "donut" } });
  expect(within(screen.getByRole("img", { name: /donut chart/i })).getByText(/100/)).toBeInTheDocument();
});

it("leaves the donut centre empty in pie view", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(within(screen.getByRole("img", { name: /pie chart/i })).queryByText(/100/)).not.toBeInTheDocument();
});

it("groups small rows as Other and lists them on request", () => {
  render(<BranchSales rows={many} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  const labels = screen.getByRole("list", { name: "Chart labels" });
  expect(labels).toHaveTextContent("Other branches");
  expect(labels).not.toHaveTextContent("G ·");
  fireEvent.click(within(labels).getByRole("button", { name: "Show 2 more" }));
  expect(labels).toHaveTextContent("G ·");
});

it("keeps the exclusion note in pie view", () => {
  render(<BranchSales rows={rows} period="This month" unassigned={3} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(screen.getByText(/3 records have no branch name/)).toBeVisible();
});
```

Add `within` to the Testing Library import.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/charts/BranchSales.test.tsx`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement**

Import `ChartStats` and `ChartStat` from `./kit`. Add `const [showOther, setShowOther] = useState(false);` beside the other state.

After `shareNote`, add:

```tsx
const measureName = byAmount ? "sales amount" : "items sold";
const shown = (amount: number) => byAmount ? formatPrice(amount, sorted[0].currency) : `${fmtNumber(amount)} items`;
const share = (amount: number) => `${Math.round(amount / total * 100)}%`;
const stats: ChartStat[] = [
  { label: `Top ${grouping}`, value: sorted[0].name, note: canShare ? `${share(value(sorted[0]))} of ${measureName}` : undefined },
  { label: `Total ${measureName}`, value: shown(total) },
  { label: grouping === "branch" ? "Branches" : "Locations", value: fmtNumber(sorted.length) },
];
const statsRow = <div className="mb-5"><ChartStats items={stats} /></div>;
const otherRows = sorted.length > 6 ? sorted.slice(5) : [];
const isShare = chartType !== "bar";
```

Replace `shareChart` with:

```tsx
const shareChart = isShare && <>
  <div className="mb-4 flex flex-wrap items-center gap-5">
    <div className="relative w-full max-w-[260px] shrink-0" role="img" aria-label={`${chartType} chart: share of ${measureName} by ${grouping}, total ${shown(total)}. Exact values are listed beside it.`}>
      <ResponsiveContainer width="100%" height={240}>
        <PieChart>
          <Pie data={shareData} dataKey="value" nameKey="name" innerRadius={chartType === "donut" ? 62 : 0} outerRadius={92} paddingAngle={1} isAnimationActive={false}>
            {shareData.map((row, index) => <Cell key={row.name} fill={COLORS[index]} stroke="var(--surface)" />)}
          </Pie>
          <Tooltip formatter={(amount: number, name: string) => [shown(amount), name]}
            contentStyle={{ background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 12 }} itemStyle={{ color: "var(--text)" }} />
        </PieChart>
      </ResponsiveContainer>
      {chartType === "donut" && <div className="pointer-events-none absolute inset-0 grid place-content-center px-16 text-center">
        <p className="break-words text-base font-semibold tabular-nums text-content">{shown(total)}</p>
        <p className="text-xs text-content-muted">Total</p>
      </div>}
    </div>
    <ul aria-label="Chart labels" className="min-w-0 flex-1 basis-40 space-y-3 text-sm">
      {shareData.map((row, index) => {
        const isOther = otherRows.length > 0 && index === shareData.length - 1;
        return <li key={row.name} className="flex items-start gap-2 text-content">
          <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLORS[index] }} />
          <div className="min-w-0">
            <p className="break-words font-medium">{row.name} · {share(row.value)}</p>
            <p className="mt-0.5 text-xs text-content-muted">{shown(row.value)}</p>
            {isOther && <button type="button" aria-expanded={showOther} onClick={() => setShowOther(open => !open)} className="focus-ring mt-1 rounded text-xs font-medium text-accent">{showOther ? "Show less" : `Show ${otherRows.length} more`}</button>}
            {isOther && showOther && <ul className="mt-2 space-y-1 text-xs text-content-muted">
              {otherRows.map(other => <li key={other.name} className="break-words">{other.name} · {share(value(other))} · {shown(value(other))}</li>)}
            </ul>}
          </div>
        </li>;
      })}
    </ul>
  </div>
  <p className="mb-4 text-xs text-content-muted">Share of all named {plural} · {measureName}.</p>
</>;
```

Delete `sliceKey`, its two call sites, and the `chartType === "bar" &&` conditions around the bars inside both list renderers, so the ranked list always shows its bars.

Compact variant: place `{statsRow}` after the takeaway paragraph, and render the list only in Bar view:

```tsx
{statsRow}
{shareChart}{shareNote}
{!isShare && list(sorted.slice(0, COMPACT_ROWS))}
{note}
```

Card variant: place `{statsRow}` immediately before `{shareChart}{shareNote}`, wrap the `<ol>` in `{!isShare && ...}`, and leave the `unassigned` note outside that condition.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/charts/BranchSales.test.tsx src/pages/SalesAnalytics.test.tsx && npm run typecheck`
Expected: PASS.

---

### Task 6: End-to-end and full verification

**Files:**
- Modify: `frontend/e2e/chart-readability.spec.ts`

- [ ] **Step 1: Update the end-to-end expectations**

The unfinished period is now drawn, so replace lines 53-54 with:

```ts
await expect(chart.locator(".recharts-xAxis").getByText("Oct 26", { exact: true })).toHaveCount(1);
await expect(page.getByText(/The faded month is still being recorded/)).toBeVisible();
```

In the forecast test, replace line 16 so it keeps checking the date text and also checks the new headline:

```ts
await expect(forecast.getByText(/Estimates start \d/)).toBeVisible();
await expect(forecast.getByText(/In the week of \d/)).toBeVisible();
```

After the Bar selection on line 18, add:

```ts
await expect(forecast.locator(".recharts-errorBars").first()).toBeAttached();
```

- [ ] **Step 2: Run frontend checks**

Run: `npm run typecheck && npm run lint && npm test`
Expected: PASS. Compare any failure with the pre-existing failures before calling it new.

- [ ] **Step 3: Run the end-to-end spec**

Run: `npx playwright test e2e/chart-readability.spec.ts`
Expected: PASS at 390px and 1280px, including the no-horizontal-scroll checks. Read the screenshots it writes, then check for clipped or overlapping labels. If the spec needs a stack that is not running, say so in the report rather than skipping it silently.

- [ ] **Step 4: Check the running app**

Using the in-app Browser pane, open Sales Analytics, Dashboard and a SKU detail page. Check each chart type at desktop and phone width, in light and dark themes. Check:

- Highest, lowest and average labels do not collide at the plot edges.
- The donut centre text fits inside the ring at 390px.
- `Other` expands correctly.
- The tooltip reads clearly over the unfinished period.

Fix what is found, rerunning the relevant test after each fix.

- [ ] **Step 5: Request review**

Use `superpowers:requesting-code-review` on the working-tree changes, then report results. Do not commit. The user decides how to commit alongside their uncommitted chart-picker work.
