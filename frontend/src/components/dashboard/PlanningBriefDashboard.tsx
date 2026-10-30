import { useState } from "react";
import { InventorySnapshot } from "./InventorySnapshot";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { AISummary } from "@/components/ai/AISummary";
import { DataChat } from "@/components/ai/DataChat";
import { WhatsAppStatus } from "@/components/dashboard/WhatsAppStatus";
import { BestSellers } from "@/components/dashboard/BestSellers";
import { ConfidenceGauge } from "@/components/dashboard/ConfidenceGauge";
import { SalesKpiRow } from "@/components/dashboard/SalesKpiRow";
import { WeekdayActivity } from "@/components/dashboard/WeekdayActivity";
import { DateRangePill } from "@/components/sales/DateRangePill";
import { KpiTrendCard } from "@/components/sales/KpiTrendCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Database,
  Plug,
  RefreshCw,
} from "@/components/ui/icons";
import { decisionsApi } from "@/api/decisions";
import { forecastConfidenceApi } from "@/api/forecasts";
import { dataQualityApi } from "@/api/dataQuality";
import { integrationsApi } from "@/api/integrations";
import { salesAnalyticsApi } from "@/api/salesAnalytics";
import { inventoryApi } from "@/api/inventory";
import { INTEGRATION_CATALOG_KEY, invalidatePlanningData } from "@/api/planningKeys";
import { forecastOutlook, weeklyHistory } from "@/components/dashboard/dashboardData";
import { getErrorMessage } from "@/utils/errors";
import { fmtNumber } from "@/utils/format";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { Button } from "@/components/ui/Button";
import { useAuthStore } from "@/stores/auth";
import { ForecastRunStatus } from "@/components/charts/ForecastRunStatus";
import { usePersistedForecast } from "@/hooks/usePersistedForecast";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getProductImage, useProductImagesStore } from "@/stores/productImages";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import type { ForecastRow } from "@/types/api";

type DateRange = "30" | "90" | "365";
const RANGES = [{ value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "365", label: "Last 12 months" }];
const dateLabel = (date: string) => format(parseISO(date), "d MMM yyyy");

/**
 * Portfolio line = sum of per-SKU P50s (exact for expectations). The band is
 * the sum of per-SKU P10s and P90s, which is NOT a calibrated portfolio
 * P10–P90: summed quantiles assume every SKU lands in its tail together. It is
 * labelled as exactly that on screen; no joint samples exist to do better.
 */
function aggregateForecast(rows: ForecastRow[]): ForecastRow[] {
  const byDate = new Map<string, ForecastRow>();
  rows.forEach((row) => {
    const current = byDate.get(row.forecast_date) ?? {
      sku_id: "portfolio",
      forecast_date: row.forecast_date,
      p10: 0,
      p50: 0,
      p90: 0,
    };
    current.p10 += row.p10;
    current.p50 += row.p50;
    current.p90 += row.p90;
    byDate.set(row.forecast_date, current);
  });
  return Array.from(byDate.values()).sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
}

/** One figure in the strip under the forecast; the coloured rule mirrors the reference's segments. */
function StripItem({ label, value, detail, rule, testId }: { label: string; value: string; detail: string; rule: string; testId?: string }) {
  return (
    <div className={`min-w-0 border-b-4 px-1 pb-3 ${rule}`}>
      <p className="text-xs font-medium text-content-muted">{label}</p>
      <p data-testid={testId} className={`mt-1 font-heading font-semibold leading-none text-content ${value === "Unavailable" ? "text-lg" : "text-2xl"}`}>{value}</p>
      <p className="mt-1 text-xs text-content-muted">{detail}</p>
    </div>
  );
}

export const PlanningBriefDashboard = () => {
  const industry = useWorkspaceIndustry();
  const images = useProductImagesStore((state) => state.images);
  const { decodeToken } = useAuthStore();
  const { formatPrice } = useFormattedCurrency();
  const queryClient = useQueryClient();
  const decoded = decodeToken();
  const [dateRange, setDateRange] = useState<DateRange>("90");

  const decisions = useQuery({
    queryKey: ["decisions", industry, "open"],
    queryFn: () => decisionsApi.list({ status: "open", limit: 20 }),
  });
  const forecast = usePersistedForecast({ horizon: 12, view: "summary" });
  // Weekly, to match the weekly forecast buckets (deep audit F4).
  const history = useQuery({
    queryKey: ["dashboard-history", industry, "week"],
    queryFn: () => salesAnalyticsApi.timeseries("week", 84),
    retry: false,
  });
  // Daily, for the date-range cards and the busiest-day chart.
  const sales = useQuery({
    queryKey: ["dashboard-sales", industry, "day", dateRange],
    queryFn: () => salesAnalyticsApi.timeseries("day", Number(dateRange)),
    retry: false,
  });
  const confidence = useQuery({
    queryKey: ["forecast-confidence", industry],
    queryFn: () => forecastConfidenceApi.list(100),
    retry: false,
  });
  const quality = useQuery({
    queryKey: ["data-quality", industry],
    queryFn: dataQualityApi.report,
    retry: false,
  });
  const integrations = useQuery({
    queryKey: INTEGRATION_CATALOG_KEY,
    queryFn: integrationsApi.catalog,
    retry: false,
  });
  const coverage = useQuery({
    queryKey: ["inventory-coverage", industry],
    queryFn: () => inventoryApi.coverage(),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: (id: string) => decisionsApi.accept(id),
    onSuccess: () => toast.success("Recommendation accepted and added to the ROI ledger"),
    // e.g. 409 for an expired recommendation: say why, never fail silently.
    onError: (e) => toast.error(getErrorMessage(e, "Could not accept the recommendation")),
    onSettled: () => void invalidatePlanningData(queryClient),
  });

  const response = decisions.data;
  const decisionsFailed = decisions.isError;
  const open = response?.decisions ?? [];
  const primary = open[0];
  const hasDecision = Boolean(primary);
  const totals = response?.totals;
  const portfolioConfidence = confidence.data?.portfolio_confidence ?? null;
  const confidenceBand = portfolioConfidence == null ? null : portfolioConfidence >= 80 ? "High" : portfolioConfidence >= 60 ? "Moderate" : "Low";
  const lowConfidenceSkus = (confidence.data?.skus ?? []).filter(
    (s) => s.band === "low" || s.band === "insufficient",
  ).length;
  const criticalIssues = quality.data?.critical ?? 0;
  const leadTimeAssumed = (coverage.data?.skus ?? []).filter((s) => s.lead_time_assumed).length;
  const warnings = quality.data?.issues_found;
  const stockoutRisk = Math.max(
    totals?.critical ?? 0,
    open.filter((decision) => {
      const cover = decision.inputs?.days_of_cover;
      return typeof cover === "number" && typeof decision.inputs.lead_time_days === "number" && cover <= decision.inputs.lead_time_days;
    }).length,
  );
  const currency = totals?.currency ?? "INR";
  const fmt = (value: number) => formatPrice(value, currency, { compact: true });
  const unavailable = "Unavailable";
  const reasons = primary?.reasons ?? [];
  const historyRows = history.data ? weeklyHistory(history.data) : [];
  const hasHistory = historyRows.some((point) => point.actual !== null);
  const forecastRows = aggregateForecast(forecast.data?.rows ?? []);
  const outlook = forecastOutlook(forecastRows, historyRows);
  const horizonWeeks = forecastRows.length;
  const productImage = primary ? getProductImage(
    primary.sku_id,
    industry,
    images,
    primary.sku_code ?? undefined,
  ) : null;
  const cover = primary?.inputs?.days_of_cover;
  const revenueProtected = primary?.economics?.revenue_protected ?? 0;
  const suggestedUnits = primary?.recommended_units ?? 0;
  const plannerName = (decoded?.name as string | undefined)?.split(" ")[0] ?? "Sanket";

  const days = sales.data?.series ?? [];
  const range = days.length
    ? `${dateLabel(days[0].bucket)} – ${dateLabel(sales.data?.current_bucket ?? days[days.length - 1].bucket)}`
    : RANGES.find((option) => option.value === dateRange)!.label;
  const moved = outlook.change != null && outlook.change !== 0;
  const up = (outlook.change ?? 0) > 0;

  return (
    <div className="animate-fade-in min-w-0 space-y-4">
      <PageHeader
        title="Dashboard"
        description={<>
          <span className="block font-medium text-content">
            {decisionsFailed
              ? `Good morning, ${plannerName} — part of your planning brief is unavailable`
              : hasDecision
                ? `Good morning, ${plannerName} — ${open.length} decision${open.length === 1 ? "" : "s"} need you`
                : `Good morning, ${plannerName} — your planning brief is ready`}
          </span>
          <span className="block" role={decisionsFailed ? "alert" : undefined}>
            {decisionsFailed
              ? "Decisions could not be loaded — the queue is unknown, not empty. Use Refresh brief to retry."
              : decisions.isPending
                ? "Loading decisions…"
                : hasDecision
                  ? "Here is the most important action to review today."
                  : "No open order decision currently requires approval."}
          </span>
        </>}
        actions={<>
          <DateRangePill label="Dashboard date range" text={range} value={dateRange} onChange={(value) => setDateRange(value as DateRange)} options={RANGES} />
          <Link to="/workspace/trends" className="focus-ring inline-flex h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[var(--accent)]">View latest insights <ArrowRight size={14} /></Link>
          <Button
            variant="secondary"
            icon={<RefreshCw size={14} />}
            // Every panel here derives from the same stock/forecast inputs, so they
            // refresh together (deep audit F9).
            onClick={() => {
              void invalidatePlanningData(queryClient);
              void queryClient.invalidateQueries({ queryKey: ["dashboard-sales"] });
              void queryClient.invalidateQueries({ queryKey: ["dashboard-top-products"] });
              forecast.requestRefresh();
            }}
            loading={decisions.isFetching || forecast.isFetching || quality.isFetching || coverage.isFetching}
          >
            Refresh brief
          </Button>
        </>}
      />

      <SalesKpiRow series={sales.data} loading={sales.isLoading} failed={sales.isError}>
        <KpiTrendCard label="Stockout risk" value={decisionsFailed ? unavailable : decisions.isPending ? "Loading…" : String(stockoutRisk)}
          note="Open items at or below lead time" changeLabel="" unavailable="Based on open order decisions" />
      </SalesKpiRow>

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(300px,1fr)]">
        <div className="min-w-0 space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
            <div className="mb-3 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-heading text-[15px] font-semibold tracking-tight text-content">Forecast snapshot</h2>
                <p className="mt-1 text-xs leading-relaxed text-content-muted">Weekly actuals (complete Monday–Sunday UTC weeks) against expected weekly demand. The shaded band is the sum of per-SKU P10–P90 ranges — not a calibrated portfolio interval.</p>
              </div>
              <Link to="/workspace/forecasts" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--accent)]">Open forecast <ArrowRight size={13} /></Link>
            </div>
            <ForecastRunStatus forecast={forecast.data} stale={forecast.stale} refreshing={forecast.refreshing} generating={forecast.generating} queued={forecast.refreshStatus?.status === "pending"} waitingForOtherIndustry={forecast.waitingForOtherIndustry} error={forecast.refreshError} />
            {forecast.isError && forecastRows.length > 0 && <p role="alert" className="text-xs text-content-muted">
              Saved forecast could not be reloaded; displaying the last saved result. {getErrorMessage(forecast.error)}
            </p>}
            {forecast.isError && !forecastRows.length ? (
              <p role="alert" className="py-6 text-sm text-content-muted">Forecast service unavailable. Open Forecasts to retry; no substitute prediction is shown.</p>
            ) : forecastRows.length ? (
              <div className="mt-3 grid min-w-0 gap-5 lg:grid-cols-[minmax(150px,190px)_minmax(0,1fr)]">
                <div role="group" aria-label="Expected demand" className="self-center">
                  <p className="t-label">Expected demand</p>
                  <p className="mt-2 font-heading text-4xl font-semibold tracking-tight tabular-nums text-content">{fmtNumber(Math.round(outlook.expected))}</p>
                  <p className="mt-1 text-xs text-content-muted">units over the next {horizonWeeks} week{horizonWeeks === 1 ? "" : "s"}</p>
                  <p className="mt-3 text-xs text-content-muted">
                    {outlook.change == null
                      ? "Not enough recorded history to compare"
                      : <>
                        {moved
                          ? <span className={`inline-flex items-center gap-0.5 font-semibold ${up ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                              {up ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
                              <span className="sr-only">{up ? "Up " : "Down "}</span>{(Math.abs(outlook.change) * 100).toFixed(1)}%
                            </span>
                          : <span className="font-semibold text-content">No change</span>}
                        {" "}vs the {horizonWeeks} recorded week{horizonWeeks === 1 ? "" : "s"} before
                      </>}
                  </p>
                </div>
                <ForecastChart rows={forecastRows} history={historyRows} height={220} unitLabel="units / week" />
              </div>
            ) : <p className="py-6 text-sm text-content-muted">{forecast.isFetching ? "Generating forecast…" : "No forecast available. Upload sufficient sales history to begin."}</p>}

            <div className="mt-5 grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
              <StripItem rule="border-[var(--accent)]" label="Orders due" value={decisionsFailed ? unavailable : String(totals?.purchase_orders ?? open.length)} detail={decisionsFailed ? "decisions could not be loaded" : `${(totals?.units_to_order ?? 0).toLocaleString()} units`} />
              <StripItem rule="border-emerald-500" label="Revenue at risk (estimate)" value={decisionsFailed || totals?.revenue_protected == null ? unavailable : fmt(totals.revenue_protected)} detail={!decisionsFailed && totals && totals.revenue_protected == null ? "needs a unit price for every open order" : "covered if the open orders are placed"} />
              <StripItem rule="border-amber-500" label="Data warnings" testId="summary-data-warnings" value={quality.isError ? unavailable : warnings == null ? "…" : String(warnings)} detail={quality.isError ? "data-quality check failed" : criticalIssues ? `${criticalIssues} critical` : "need attention"} />
            </div>
          </section>

          <section data-has-decision={hasDecision} className={`rounded-2xl border p-4 dark:bg-surface ${hasDecision ? "border-emerald-700/20 bg-[color-mix(in_srgb,var(--surface)_88%,#DFF4EF)]" : "border-sky-700/20 bg-[color-mix(in_srgb,var(--surface)_90%,#E7F2F5)]"}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 gap-3">
                {productImage && <img
                  src={productImage}
                  alt={`${primary?.sku_code ?? "Recommended SKU"} product`}
                  className="h-16 w-16 shrink-0 rounded-xl border border-line bg-surface-2 object-cover"
                />}
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold uppercase text-content-muted">{primary?.sku_code ?? `${industry} planning`}</p>
                  <h2 className="mt-1 font-heading text-xl font-semibold text-content">
                    {hasDecision ? "Review the stock recommendation" : "Review demand and stock"}
                  </h2>
                  <p className="mt-0.5 text-sm text-content-muted">
                    {hasDecision
                      ? "Based on recorded stock, demand and lead-time inputs."
                      : "Add sales history and stock to prepare your next order."}
                  </p>
                </div>
              </div>
            </div>

            {hasDecision ? (
              <div className="mt-4 border-t border-line pt-3">
                <div className="mb-2 flex items-center justify-between gap-4">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-content-subtle">Why this is happening</h3>
                </div>
                {reasons.length ? (
                  <ul className="space-y-2">
                    {reasons.map((reason, index) => (
                      <li key={`${reason.code}-${index}`} className="text-sm text-content">{reason.text}</li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-content-muted">No supporting reasons recorded. Review the decision inputs before acting.</p>}
              </div>
            ) : (
              <div className="mt-4 border-t border-line pt-3">
                <div className="flex items-center justify-between gap-4">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-content-subtle">Decision readiness</h3>
                  <span className="text-xs text-content-subtle">No recommendation invented</span>
                </div>
                <dl className="mt-2 grid gap-2 sm:grid-cols-3">
                  <div className="rounded-xl bg-surface/70 px-3 py-2"><dt className="text-xs text-content-muted">Demand history</dt><dd className="mt-0.5 text-sm font-semibold text-content">{history.isError ? unavailable : hasHistory ? "Available" : "Needs data"}</dd></div>
                  <div className="rounded-xl bg-surface/70 px-3 py-2"><dt className="text-xs text-content-muted">Forecast signal</dt><dd className="mt-0.5 text-sm font-semibold text-content">{forecastRows.length ? "Available" : "Needs data"}</dd></div>
                  <div className="rounded-xl bg-surface/70 px-3 py-2"><dt className="text-xs text-content-muted">Order action</dt><dd className="mt-0.5 text-sm font-semibold text-content">{decisionsFailed ? unavailable : "None open"}</dd></div>
                </dl>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-content-subtle">{hasDecision ? "Recommendation" : "Next planning step"}</p>
                <p className="mt-1 font-heading text-xl font-semibold text-content">
                  {primary?.headline ?? (suggestedUnits ? `Order ${suggestedUnits.toLocaleString()} units` : "Review stock coverage before placing an order")}
                </p>
                {hasDecision ? (
                  <p className="mt-1 text-xs text-content-muted">
                    {typeof cover === "number" ? `${cover.toFixed(0)} days cover` : "Coverage pending"} · Service level target: {typeof primary?.inputs.service_level === "number" ? `${Math.round(primary.inputs.service_level * 100)}%` : "Unavailable"}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-content-muted">No order recommendation is shown because Sanket has not produced an auditable action for this industry.</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {typeof cover === "number" && <div className="border-r border-line pr-3"><p className="font-mono text-lg font-semibold">{cover.toFixed(0)} days</p><p className="text-xs text-content-subtle">Cover left</p></div>}
                {revenueProtected > 0 && <div><p className="font-mono text-lg font-semibold">{fmt(revenueProtected)}</p><p className="text-xs text-content-subtle">Revenue protected</p></div>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to={hasDecision ? "/workspace/decisions" : "/workspace/inventory"}><Button variant="secondary">{hasDecision ? "Review order" : "Review inventory"}</Button></Link>
                {!hasDecision && <Link to="/workspace/forecasts"><Button>Open forecast</Button></Link>}
                {primary && <Button icon={<Check size={14} />} onClick={() => accept.mutate(primary.id)} loading={accept.isPending}>Accept recommendation</Button>}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs" aria-label="What the confidence and warnings are made of">
              {lowConfidenceSkus > 0 && <Link to="/workspace/forecasts" className="font-semibold text-amber-700 underline-offset-2 hover:underline dark:text-amber-300">{lowConfidenceSkus} low-confidence SKU{lowConfidenceSkus === 1 ? "" : "s"}</Link>}
              {criticalIssues > 0 && <Link to="/workspace/data-quality" className="font-semibold text-rose-700 underline-offset-2 hover:underline dark:text-rose-300">{criticalIssues} critical data issue{criticalIssues === 1 ? "" : "s"}</Link>}
              {leadTimeAssumed > 0 && <Link to="/workspace/inventory" className="font-semibold text-amber-700 underline-offset-2 hover:underline dark:text-amber-300">{leadTimeAssumed} SKU{leadTimeAssumed === 1 ? " uses" : "s use"} an assumed lead time</Link>}
              <span className="text-content-subtle">Confidence is a data-quality heuristic, not a held-out accuracy score.</span>
            </div>
          </section>

          <BestSellers />
        </div>

        <div className="min-w-0 space-y-4">
          <WeekdayActivity series={sales.data} loading={sales.isLoading} failed={sales.isError} onRetry={() => void sales.refetch()} />
          <ConfidenceGauge
            score={confidence.isError ? null : portfolioConfidence}
            band={confidenceBand}
            pending={confidence.isPending}
            failed={confidence.isError}
            reason={confidence.data?.reason}
          />
          <DataChat variant="card" />
        </div>
      </div>

      <InventorySnapshot skus={coverage.data?.skus} confidence={confidence.data?.skus} unavailable={coverage.isError} />

      <section className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-4 rounded-2xl border border-line bg-surface px-5 py-4">
        <h2 className="font-heading text-sm font-semibold text-content">System readiness</h2>
        <dl className="grid flex-1 gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-3"><Database size={17} className="text-emerald-600" /><div><dt className="text-xs font-semibold text-content">Data freshness</dt><dd className="text-xs text-content-subtle">{quality.isError ? "Check failed" : quality.data ? "Audit updated" : "Checking sources"}</dd></div></div>
          <div className="flex items-center gap-3"><Plug size={17} className="text-emerald-600" /><div><dt className="text-xs font-semibold text-content">Integrations</dt><dd className="text-xs text-content-subtle">{integrations.isError ? unavailable : integrations.data ? `${integrations.data.connected} connected` : "Checking…"}</dd></div></div>
          <WhatsAppStatus />
        </dl>
      </section>
      <details open className="min-w-0 rounded-xl border border-line bg-surface px-4 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-content-muted">AI planning summary (optional)</summary>
        <div className="pt-2">
          <AISummary feature="planning_brief" runId={forecast.data?.run_id} contextKey={JSON.stringify([industry, decisions.data, forecast.data?.run_id, quality.data, coverage.data])} />
        </div>
      </details>
    </div>
  );
};
