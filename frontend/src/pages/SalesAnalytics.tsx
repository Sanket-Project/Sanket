import { useEffect, useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { format, parseISO } from "date-fns";
import { Maximize2, CircleDollarSign, Package, Calendar, Receipt } from "@/components/ui/icons";
import { salesAnalyticsApi, type SalesBucket, type SalesTimeseriesPoint, type TopProductPeriod, type TopProductRow } from "@/api/salesAnalytics";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageActionsSlot } from "@/components/ui/PageActions";
import { StepSection } from "@/components/ui/StepSection";
import { SanketAstryx } from "@/components/astryx/SanketAstryx";
import { BandCard } from "@/components/astryx/BandCard";
import { Grid } from "@astryxdesign/core/Grid";
import { VStack } from "@astryxdesign/core/Stack";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Section } from "@/components/ui/Section";
import { MetricTile } from "@/components/ui/MetricTile";
import { Modal } from "@/components/ui/Modal";
import { Table, type Column } from "@/components/ui/Table";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { ChartFrame, ChartStats, type ChartStat } from "@/components/charts/kit";
import { seriesStats } from "@/components/charts/chartInsights";
import { ChartTypeSelect } from "@/components/charts/ChartTypeSelect";
import { useChartType, TREND_TYPES } from "@/components/charts/useChartType";
import { BranchSales } from "@/components/charts/BranchSales";
import { DateRangePill } from "@/components/sales/DateRangePill";
import { KpiTrendCard } from "@/components/sales/KpiTrendCard";
import { SalesTrendPlot } from "@/components/sales/SalesTrendPlot";
import { WarehouseSalesTable } from "@/components/sales/WarehouseSalesTable";
import { WarehouseSelector } from "@/components/sales/WarehouseSelector";
import { LiveIndicator } from "@/components/realtime/LiveIndicator";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtNumber } from "@/utils/format";
import { percentChange } from "@/utils/salesComparison";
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
    await Promise.all(["client-reports", "sales-summary", "sales-timeseries", "sales-top-products", "sales-branches", "sales-branch-skus"].map(key => cache.invalidateQueries({ queryKey: [key] })));
  }});
  const { formatPrice } = useFormattedCurrency();
  const [granularity, setGranularity] = useState<Granularity>("month");
  const [dateRange, setDateRange] = useState<DateRange>("365");
  const [topPeriod, setTopPeriod] = useState<TopProductPeriod>("year");
  const [warehouse, setWarehouse] = useState("");
  const [metric, setMetric] = useState<"revenue" | "units">("revenue");
  const [expanded, setExpanded] = useState(false);
  const [chartType, setChartType] = useChartType("sales-trend", TREND_TYPES, "area");
  const reports = useQuery({
    queryKey: ["client-reports", industry],
    queryFn: async () => (await apiClient.get<{ status: string; report: ClientReportData | null }>("/analytics/sales/client-reports")).data,
  });
  const transactionsEnabled = reports.isSuccess && !reports.data?.report;
  const location = warehouse || undefined;
  const summaryQuery = useQuery({ queryKey: ["sales-summary", industry, warehouse], queryFn: () => salesAnalyticsApi.summary(location), enabled: transactionsEnabled, refetchInterval: 60_000, placeholderData: keepPreviousData });
  const seriesQuery = useQuery({ queryKey: ["sales-timeseries", industry, granularity, dateRange, warehouse], queryFn: () => salesAnalyticsApi.timeseries(granularity, Number(dateRange), location), enabled: transactionsEnabled, refetchInterval: 60_000 });
  const topQuery = useQuery({ queryKey: ["sales-top-products", industry, topPeriod, warehouse], queryFn: () => salesAnalyticsApi.topProducts(topPeriod, 10, location), enabled: transactionsEnabled, refetchInterval: 60_000 });
  const branchesQuery = useQuery({ queryKey: ["sales-branches", industry, dateRange, granularity], queryFn: () => salesAnalyticsApi.branches(Number(dateRange), granularity), enabled: transactionsEnabled, refetchInterval: 60_000 });

  // A shorter date range can drop the chosen warehouse, and with it the only way to clear the filter.
  const branchRows = branchesQuery.data?.branches;
  useEffect(() => {
    if (warehouse && branchRows && (branchRows.length < 2 || !branchRows.some(row => row.code === warehouse))) setWarehouse("");
  }, [warehouse, branchRows]);

  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = subscribe(event => {
      if (event.type !== "sale.created" || (event.industry && event.industry !== industry)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        for (const key of ["sales-summary", "sales-timeseries", "sales-top-products", "sales-branches", "sales-branch-skus"]) {
          void cache.invalidateQueries({ queryKey: [key, industry] });
        }
      }, 500);
    });
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, [subscribe, cache, industry]);

  const series = seriesQuery.data;
  const chartData = useMemo(() => (series?.series ?? []).filter(point => point.bucket !== series?.current_bucket).map(point => ({ bucket: point.bucket, revenue: point.gross_revenue, units: point.units_sold })), [series]);
  const partial = series?.series.find(point => point.bucket === series.current_bucket);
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
  const latest = completed.at(-1);
  const earlier = completed.length > 1 ? completed[0] : undefined;
  const before = chartMetric === "revenue" ? earlier?.gross_revenue : earlier?.units_sold;
  const after = chartMetric === "revenue" ? latest?.gross_revenue : latest?.units_sold;
  const trend = earlier && latest && before != null && after != null && before > 0
    ? `${chartMetric === "revenue" ? "Sales" : "Items sold"} ${after === before ? "stayed the same" : `${after > before ? "rose" : "fell"} ${(Math.abs(after - before) / before * 100).toFixed(1)}%`} in ${format(parseISO(latest.bucket), granularity === "month" ? "MMM yyyy" : "'the period starting' d MMM yyyy")} compared with ${format(parseISO(earlier.bucket), granularity === "month" ? "MMM yyyy" : "d MMM yyyy")}.`
    : null;
  const money = (value: number) => chartMetric === "revenue" ? formatPrice(value, series?.currency) : fmtNumber(value);

  // Card figures. Sparklines use finished periods only: the one still filling up would read as a fall.
  const prior = series?.previous_period ?? null;
  const settled = (series?.series ?? []).filter(point => !series?.current_bucket || point.bucket < series.current_bucket);
  const seriesReady = seriesQuery.isSuccess && observed.length > 0;
  const recordsCounted = seriesReady && observed.every(point => point.transactions != null);
  const periodRecords = observed.reduce((sum, point) => sum + (point.transactions ?? 0), 0);
  const orderValue = !mixed && recordsCounted && periodRecords > 0 ? periodRevenue / periodRecords : null;
  const priorOrderValue = prior?.gross_revenue != null && prior.transactions > 0 ? prior.gross_revenue / prior.transactions : null;
  const noComparison = (earlierValue: number | null | undefined, inMoney: boolean) =>
    !seriesReady ? (seriesQuery.isLoading ? "Loading…" : "Comparison unavailable")
      : inMoney && mixed ? "Mixed currencies can't be compared"
      : !prior ? "No earlier sales to compare"
      : earlierValue == null ? "Earlier sales used another currency"
      : "No sales in the previous period";
  const cardValue = (value: ReactNode) => seriesQuery.isLoading ? "Loading…" : !seriesReady ? "Unavailable" : value;
  const revenuePoints = mixed ? undefined : settled.map(point => point.units_sold == null ? null : point.gross_revenue);

  const historyColumns: Column<SalesTimeseriesPoint>[] = [
    { key: "bucket", header: "Period starting", rowHeader: true, render: p => dateLabel(p.bucket) },
    { key: "units", header: "Items sold", align: "right", render: p => p.units_sold == null ? "No records" : fmtNumber(p.units_sold) },
    { key: "sales", header: "Sales", align: "right", render: p => p.units_sold == null ? "No records" : p.gross_revenue == null ? Object.entries(p.revenue_by_currency ?? {}).map(([code, amount]) => formatPrice(amount, code)).join(" · ") || "Unavailable" : formatPrice(p.gross_revenue, series?.currency) },
  ];
  const productColumns: Column<TopProductRow & { rank: number }>[] = [
    { key: "rank", header: "#", width: "3rem", render: p => <span className="grid h-6 w-6 place-items-center rounded-full bg-surface-3 text-xs font-semibold text-content-muted">{p.rank}</span> },
    { key: "name", header: "Product", priority: "primary", sortValue: p => p.product_name, render: p => <><p className="break-words font-medium text-content">{p.product_name}</p><p className="mt-0.5 break-all text-xs text-content-muted">Product code: {p.sku_code}</p></> },
    { key: "units", header: "Items sold", align: "right", priority: "secondary", sortValue: p => p.units_sold, render: p => fmtNumber(p.units_sold) },
    { key: "sales", header: "Sales amount", align: "right", sortValue: p => p.gross_revenue, render: p => <>{formatPrice(p.gross_revenue, p.currency)}{p.returns > 0 && <span className="block text-xs text-content-muted">{fmtNumber(p.returns)} returned</span>}</> },
  ];

  const deleteButton = canDelete && <Button variant="danger-outline" onClick={() => setConfirmDelete(true)}>Delete all sales</Button>;
  const rangePill = summaryQuery.isSuccess && <DateRangePill label="Sales date range" text={period} value={dateRange} onChange={value => setDateRange(value as DateRange)} options={RANGES} />;
  const header = <PageHeader title="Sales Analytics" description="Turn your sales data into decisions. Explore performance, trends and key products."
    actions={deleteButton || undefined} />;
  const deleteDialog = canDelete && <ConfirmDialog open={confirmDelete} onClose={() => { setConfirmDelete(false); deletion.reset(); }} title="Delete all sales?" confirmLabel="Confirm delete all sales" loading={deletion.isPending} onConfirm={() => deletion.mutate()} message={<><p>This permanently deletes sales history, related returns and imported reports for {industry}. Products and inventory are kept.</p>{deletion.isError && <p role="alert" className="mt-3 text-sm text-red-700">{getErrorMessage(deletion.error, "Sales could not be deleted. Please try again.")}</p>}</>} />;
  const page = (body: ReactNode) => <SanketAstryx><section aria-label="Sales performance overview" className="sales-overview">
    <VStack gap={3}>{header}{deleteDialog}{body}</VStack>
  </section></SanketAstryx>;

  if (reports.isLoading) return page(<LoadingState variant="card" label="Loading sales" />);
  if (reports.isError) return page(<ErrorState title="Client reports unavailable" message="We couldn't load these numbers. Try again." retryLabel="Retry reports" onRetry={() => void reports.refetch()} />);
  if (reports.data?.report) return <div className="space-y-2">{canDelete && <div className="flex justify-end">{deleteButton}</div>}{deleteDialog}<ClientReports report={reports.data.report} /></div>;
  if (summaryQuery.isLoading) return page(<LoadingState variant="card" label="Loading sales" />);
  if (summaryQuery.isError || !summaryQuery.data) return page(<ErrorState title="Sales unavailable" message="We couldn't load these numbers. Try again." retryLabel="Retry sales" onRetry={() => void summaryQuery.refetch()} />);
  const summary = summaryQuery.data;

  const chartState = seriesQuery.isLoading ? "loading" : seriesQuery.isError ? "error" : !chartData.some(point => point[chartMetric] != null) ? "empty" : "ready";
  const emptyTitle = partial ? "No completed periods to chart yet" : "No sales history for this date range";
  const emptyReason = <>{partial ? "The current period is still being recorded. It is shown above, not drawn as a completed period." : "Try another period, or connect a sales source and import your history."} <span className="mt-3 block">{connectSource}</span></>;
  const partialValue = chartMetric === "revenue" ? partial?.gross_revenue : partial?.units_sold;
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
  const plot = (height: number) => <SalesTrendPlot chartType={chartType} points={trendPoints} height={height}
    partial={partial && partialValue != null ? { key: partial.bucket, value: partialValue } : null}
    seriesLabel={chartMetric === "revenue" ? "Sales before returns" : "Items sold"}
    ariaLabel={`${chartType} chart: ${chartMetric === "revenue" ? "Sales amount" : "Items sold"} by ${granularity}. Exact values are in the sales history table below.`}
    formatValue={money} formatDate={dateLabel}
    formatAxisValue={value => chartMetric === "revenue" ? formatPrice(value, series?.currency, { compact: true }) : fmtNumber(value)}
    formatTick={value => format(parseISO(value), granularity === "month" ? "MMM yy" : "d MMM")} />;
  const namedBranches = (branchesQuery.data?.branches ?? []).filter(row => row.name.trim());
  const hasLocations = namedBranches.length > 0;
  const noun = branchesQuery.data?.noun ?? "warehouse";
  const branchPeriod = branchesQuery.data?.period_start ? `${dateLabel(branchesQuery.data.period_start)} – ${dateLabel(branchesQuery.data.as_of)}` : period;

  return page(<>
    {/* Astryx dashboard band 1: one overview card. Range, location and page actions on top,
        the four headline numbers below, all re-reading from that one filter. */}
    <BandCard title="Sales overview" subtitle={`${period} · before returns`} actions={<>
      {namedBranches.length > 1 && <WarehouseSelector rows={namedBranches} value={warehouse} onChange={setWarehouse} noun={noun} />}
      {rangePill}
      <PageActionsSlot />
    </>}>
      <Grid columns={{ minWidth: 220, repeat: "fit" }} gap={3}>
      <KpiTrendCard bare icon={<CircleDollarSign size={16} aria-hidden="true" />} label="Sales (before returns)" value={cardValue(periodMoney)} points={revenuePoints}
        change={mixed || !seriesReady ? null : percentChange(periodRevenue, prior?.gross_revenue ?? null)} changeLabel="vs previous period"
        unavailable={noComparison(prior?.gross_revenue, true)} />
      <KpiTrendCard bare icon={<Package size={16} aria-hidden="true" />} label="Items sold" value={cardValue(fmtNumber(periodUnits))} note="Before returns" points={settled.map(point => point.units_sold)}
        change={seriesReady ? percentChange(periodUnits, prior?.units_sold ?? null) : null} changeLabel="vs previous period"
        unavailable={noComparison(prior?.units_sold, false)} />
      <KpiTrendCard bare icon={<Calendar size={16} aria-hidden="true" />} label="This month" value={<BucketMoney bucket={summary.month} currency={summary.currency} />} points={revenuePoints}
        change={summary.month.revenue_delta} changeLabel="vs same days last month" unavailable="Comparison unavailable" />
      <KpiTrendCard bare icon={<Receipt size={16} aria-hidden="true" />} label="Average order value" value={cardValue(orderValue == null ? "Unavailable" : formatPrice(orderValue, series?.currency))}
        points={mixed ? undefined : settled.map(point => point.transactions && point.gross_revenue != null ? point.gross_revenue / point.transactions : null)}
        change={percentChange(orderValue, priorOrderValue)} changeLabel="vs previous period"
        unavailable={seriesReady && mixed ? "Mixed currencies can't be averaged" : seriesReady && !recordsCounted ? "Sales records are not counted yet" : noComparison(priorOrderValue, true)} />
    </Grid>
    </BandCard>

    <div className="min-w-0 space-y-3">
      <ChartFrame title="Sales over time" description={`${GROUPING.find(group => group.value === granularity)!.label} sales trend`} height={320} summary={chartSummary}
        controls={<>
          <ChartTypeSelect label="Sales chart type" value={chartType} onChange={setChartType} types={TREND_TYPES} />
          <SegmentedControl label="Chart grouping" size="sm" value={granularity} onChange={setGranularity} options={GROUPING} />
          {!mixed && <Select size="sm" aria-label="Chart measure" value={metric} onChange={event => setMetric(event.target.value as typeof metric)} options={[{ value: "revenue", label: "Sales amount" }, { value: "units", label: "Items sold" }]} />}
          <button type="button" aria-label="Expand chart" onClick={() => setExpanded(true)} className="focus-ring grid h-8 w-8 place-items-center rounded-lg border border-line text-content-muted transition-colors duration-fast ease-standard hover:border-line-strong hover:text-content"><Maximize2 size={15} aria-hidden="true" /></button>
        </>}
        state={chartState} emptyTitle={emptyTitle} emptyReason={emptyReason} onRetry={() => void seriesQuery.refetch()}>
        {plot(320)}
      </ChartFrame>
      {seriesQuery.isSuccess && observed.length > 0 && <>
        {mixed && <p className="text-sm text-content-muted">Amounts use different currencies. This chart compares items sold instead.</p>}
        <p className="text-xs text-content-muted">{partial ? `The faded ${granularity} is still being recorded, so it is left out of the average and the trend.` : "The chart uses recorded periods."} A zero means no sales were recorded after trading began; a gap means no history is available.</p>
        <details className="border-t border-line pt-3">
          <summary className="focus-ring cursor-pointer rounded py-2 text-sm font-medium text-content">See exact sales history</summary>
          <Table data={series?.series ?? []} rowKey={p => p.bucket} columns={historyColumns} caption="Sales history, before returns" density="compact" maxHeight={320} />
        </details>
      </>}
    </div>
    <Modal open={expanded} onClose={() => setExpanded(false)} title="Sales over time" size="wide">
      <div className="mb-4 flex justify-end"><ChartTypeSelect label="Sales chart type" value={chartType} onChange={setChartType} types={TREND_TYPES} /></div>
      {(chartState === "ready" || chartState === "empty") && <div className="mb-4">{chartSummary}</div>}
      {chartState === "loading" ? <LoadingState variant="chart" label="Loading chart" />
        : chartState === "error" ? <ErrorState onRetry={() => void seriesQuery.refetch()} />
        : chartState === "empty" ? <UnavailableState title={emptyTitle} reason="Try another period." />
        : plot(480)}
    </Modal>

    {/* Astryx dashboard band 3: supporting tables, side by side when there is room. */}
    <StepSection step={3} title="Where and what sells" hint="Sales by location and your best sellers for the period">
    <div className={hasLocations || branchesQuery.isError ? "grid items-start gap-3 lg:grid-cols-2" : undefined}>
      {branchesQuery.isError ? <ErrorState title="Location comparison unavailable" retryLabel="Retry locations" onRetry={() => void branchesQuery.refetch()} /> : <BranchSales variant="compact" grouping="location" period={branchPeriod} rows={(branchesQuery.data?.branches ?? []).map(row => ({ name: row.name, amount: row.gross_revenue, units: row.units_sold, currency: row.currency, revenue_by_currency: row.revenue_by_currency }))} unassigned={branchesQuery.data?.unassigned_records} />}

      <Card title="Top selling products" description="Choose a period to see rankings"
        action={<Select size="sm" aria-label="Product sales period" value={topPeriod} onChange={event => setTopPeriod(event.target.value as TopProductPeriod)} options={TOP_PERIODS} />}>
        {topQuery.isLoading ? <LoadingState variant="table" rows={5} label="Loading products" />
          : topQuery.isError ? <ErrorState title="Product sales unavailable" retryLabel="Retry products" onRetry={() => void topQuery.refetch()} />
          : !topQuery.data?.products.length ? <UnavailableState title="No sales recorded for this period" reason="Try another period, or connect a sales source and import your history." action={connectSource} />
          : <Table data={topQuery.data.products.map((p, i) => ({ ...p, rank: i + 1 }))} rowKey={p => p.sku_id} columns={productColumns} caption="Best-selling products" density="compact" mobile="cards" maxHeight={440} />}
      </Card>
    </div>
    </StepSection>
    {namedBranches.length > 1 && <WarehouseSalesTable rows={namedBranches} lookbackDays={Number(dateRange)} period={branchPeriod} unassigned={branchesQuery.data?.unassigned_records ?? 0} noun={noun} />}

    <Section title="Today · live feed" description={`Recorded totals · updated ${format(parseISO(summary.as_of), "d MMM, HH:mm")} · times shown in your local timezone`} actions={<LiveIndicator />}>
      <div className="grid gap-2 sm:grid-cols-3">
        <MetricTile icon={<CircleDollarSign size={16} aria-hidden="true" />} label="Sales before returns" provenance="recorded" value={<BucketMoney bucket={summary.today} currency={summary.currency} />} />
        <MetricTile icon={<Package size={16} aria-hidden="true" />} label="Items sold" provenance="recorded" value={fmtNumber(summary.today.units_sold)} />
        <MetricTile icon={<Receipt size={16} aria-hidden="true" />} label="Sales records" provenance="recorded" value={fmtNumber(summary.today.transactions)} hint={summary.today.returns ? `${fmtNumber(summary.today.returns)} items returned` : "No returns today"} />
      </div>
    </Section>

    <details className="rounded-2xl surface-glass p-6">
      <summary className="focus-ring cursor-pointer rounded py-1 font-medium text-content">Calendar totals & comparisons</summary>
      <p className="mt-3 text-sm text-content-muted">Comparisons use the same elapsed time in the previous calendar period. Sales amounts are before returns. Sales records may contain multiple items.</p>
      <div className="mt-5 grid gap-2 sm:grid-cols-3">{([["This year", summary.year, "the same elapsed period last year"], ["This month", summary.month, "the same elapsed period last month"], ["This week", summary.week, "the same elapsed period last week"]] as const).map(([label, b, baseline]) =>
        <MetricTile icon={<Calendar size={16} aria-hidden="true" />} key={label} label={label} provenance="recorded" value={<BucketMoney bucket={b} currency={summary.currency} />}
          hint={<>{fmtNumber(b.units_sold)} items sold<span className="mt-1 block">{b.revenue_delta == null ? "Comparison unavailable" : `${Math.abs(b.revenue_delta * 100).toFixed(1)}% ${b.revenue_delta >= 0 ? "more" : "less"} sales`} · vs {baseline}</span></>} />)}</div>
      <p className="mt-4 text-sm text-content-muted">Average sales amount per record this month: {month?.gross_revenue == null || !month.transactions ? "Unavailable" : formatPrice(month.gross_revenue / month.transactions, month.currency)}</p>
    </details>
  </>);
};

function BucketMoney({ bucket, currency }: { bucket: SalesBucket; currency: string | null }) {
  const { formatPrice } = useFormattedCurrency();
  return <>{bucket.gross_revenue != null ? formatPrice(bucket.gross_revenue, bucket.currency ?? currency) : Object.entries(bucket.revenue_by_currency).map(([code, value]) => formatPrice(value, code)).join(" · ") || "Unavailable"}{bucket.gross_revenue == null && <span className="mt-1 block font-sans text-xs font-normal text-content-muted">Mixed currencies · shown separately</span>}</>;
}
