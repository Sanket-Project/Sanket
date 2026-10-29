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
