import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { Play, Download, RefreshCw, Calendar, Gauge, Clock } from "@/components/ui/icons";
import toast from "react-hot-toast";
import { exportApi } from "@/api/export";
import { forecastConfidenceApi } from "@/api/forecasts";
import { salesAnalyticsApi } from "@/api/salesAnalytics";
import { Button } from "@/components/ui/Button";
import { ForecastBoard } from "@/components/forecast-board/ForecastBoard";
import { ForecastConfidencePanel } from "@/components/charts/ForecastConfidencePanel";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { aggregateForecast, busiestWeek, describeChange, weekStartLabel, weeksText } from "@/components/charts/forecastAggregate";
import { forecastOutlook, weeklyHistory } from "@/components/dashboard/dashboardData";
import { ChangeLede } from "@/components/forecast/ChangeLede";
import { ForecastHero, type HeroState } from "@/components/forecast/ForecastHero";
import { ForecastAreaActions } from "@/components/forecast/ForecastAreaActions";
import { confidenceFact, runSourceLabel } from "@/components/forecast/heroFacts";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { usePersistedForecast } from "@/hooks/usePersistedForecast";
import { ForecastRunStatus } from "@/components/charts/ForecastRunStatus";
import { describeSource, omissionReason } from "@/utils/forecastPresentation";
import { industryDisplay } from "@/utils/colors";
import { fmtCompact, fmtNumber, fmtRelative } from "@/utils/format";
import type { IndustryCode } from "@/types/api";
import { periodProjectionApi } from "@/api/periodProjection";
import { AverageSalesProjection } from "@/components/charts/AverageSalesProjection";
import { PageLoader } from "@/components/ui/Spinner";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Table } from "@/components/ui/Table";
import { Disclosure } from "@/components/ui/Disclosure";
import { StepSection } from "@/components/ui/StepSection";
import { WinButton } from "@/components/ui/WinButton";
import { ErrorState } from "@/components/ui/StateViews";
import { historyGapText } from "@/components/forecast/historyGap";
import { useAuthStore } from "@/stores/auth";

// ─────────────────────────────────────────────────────────────────────────────
// Industry config
// ─────────────────────────────────────────────────────────────────────────────
const INDUSTRY_HORIZON_HINT: Record<IndustryCode, string> = {
  agrocenter: "26w recommended — captures full planting-to-harvest cycle",
  electronics: "12–26w — aligns with component lead-time windows",
  fashion: "12w — matches seasonal sell-through planning cycle",
  pharma: "52w — GxP-compliant annual batch planning horizon",
  hardware: "16w recommended — covers supplier lead-time + project season",
};

// ─────────────────────────────────────────────────────────────────────────────
// Horizon presets
// ─────────────────────────────────────────────────────────────────────────────
const HORIZON_PRESETS: Record<IndustryCode, { label: string; weeks: number; recommended?: boolean }[]> = {
  agrocenter: [
    { label: "8w", weeks: 8 },
    { label: "13w", weeks: 13 },
    { label: "26w", weeks: 26, recommended: true },
    { label: "52w", weeks: 52 },
  ],
  electronics: [
    { label: "4w", weeks: 4 },
    { label: "12w", weeks: 12, recommended: true },
    { label: "26w", weeks: 26 },
    { label: "52w", weeks: 52 },
  ],
  fashion: [
    { label: "4w", weeks: 4 },
    { label: "8w", weeks: 8 },
    { label: "12w", weeks: 12, recommended: true },
    { label: "26w", weeks: 26 },
  ],
  pharma: [
    { label: "13w", weeks: 13 },
    { label: "26w", weeks: 26 },
    { label: "52w", weeks: 52, recommended: true },
    { label: "104w", weeks: 104 },
  ],
  hardware: [
    { label: "8w", weeks: 8 },
    { label: "16w", weeks: 16, recommended: true },
    { label: "26w", weeks: 26 },
    { label: "52w", weeks: 52 },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

/** Optional explanation for planners who want to inspect the uncertainty model. */
function QuantileGuide() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {[
        { label: "P10 — Conservative", badge: "Lower bound", desc: "90% chance demand will exceed this. Use to avoid overstocking and free up working capital.", use: "Minimise excess stock" },
        { label: "P50 — Expected", badge: "Most likely", desc: "The median forecast — equally likely to be higher or lower. Your baseline planning number.", use: "Day-to-day planning" },
        { label: "P90 — Optimistic", badge: "Upper bound", desc: "Only 10% chance demand exceeds this. Use to set safety stock so you're protected against demand spikes.", use: "Safety stock target" },
      ].map(({ label, badge, desc, use }) => (
        <div key={label} className="rounded-xl border border-line bg-surface/60 p-4">
          <p className="t-label">{badge}</p>
          <p className="mt-1 text-sm font-medium text-content">{label}</p>
          <p className="mt-1 text-xs leading-relaxed text-content-muted">{desc}</p>
          <p className="mt-3 text-xs font-medium text-content-muted">{use}</p>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
export const ForecastsPage = () => {
  const industry = useWorkspaceIndustry();
  const tenant = useAuthStore(s => s.tenantId);
  return <ForecastMethods key={`${tenant}:${industry}`} />;
};

function ForecastMethods() {
  const industry = useWorkspaceIndustry();
  const tenant = useAuthStore(s => s.tenantId);
  const [method, setMethod] = useState<"average" | "model" | null>(null);
  const query = useQuery({ queryKey: ["average-sales", tenant, industry, "availability"],
    queryFn: () => periodProjectionApi.get({ limit: 1 }), retry: false });
  if (query.isLoading) return <PageLoader />;
  if (query.isError && method !== "model") return <div className="space-y-3">
    <ErrorState title="Forecast methods could not be loaded" message="The report-based projection did not respond. You can retry, or open the Chronos model forecast directly." retryLabel="Retry methods" onRetry={() => void query.refetch()} />
    <div className="flex justify-center"><Button variant="secondary" onClick={() => setMethod("model")}>Open Chronos model</Button></div>
  </div>;
  if (query.data?.status !== "available") return <ChronosForecastPage />;
  return <div className="space-y-2.5">
    <SegmentedControl label="Forecast method" value={method === "model" ? "model" : "average"} onChange={setMethod}
      options={[{ value: "average", label: "Average-sales projection" }, { value: "model", label: "Chronos model" }]} />
    {method === "model" ? <ChronosForecastPage /> : <AverageSalesProjection />}
  </div>;
}

const RANGE_NOTE = "The range adds the lower and upper estimates across products. It is the sum of per-SKU P10–P90 ranges — not a calibrated portfolio interval. Recorded sales use complete Monday–Sunday UTC weeks.";

/** The Standard forecast tab: the answer first, then each product, then settings and fine print (spec §7.2). */
const ChronosForecastPage = () => {
  const industry = useWorkspaceIndustry();
  const navigate = useNavigate();
  const displayName = industryDisplay[industry];
  const presets = HORIZON_PRESETS[industry];
  const recommendedWeeks = presets.find((p) => p.recommended)?.weeks ?? presets[1].weeks;
  const [horizon, setHorizon] = useState(recommendedWeeks);
  // The portfolio summary carries every run fact this page shows; the board loads its SKUs itself.
  const run = usePersistedForecast({ horizon, view: "summary" });
  const history = useQuery({ queryKey: ["dashboard-history", industry, "week"], queryFn: () => salesAnalyticsApi.timeseries("week", 84), retry: false });
  const confidence = useQuery({ queryKey: ["forecast-confidence", industry], queryFn: () => forecastConfidenceApi.list(100), retry: false });
  const result = run.data;
  const source = describeSource(result?.source);
  const runError = run.isError ? getErrorMessage(run.error, "Saved forecast could not be loaded.") : null;
  const omitted = result?.omitted ?? [];
  const skuLookup = useMemo(() => new Map(Object.entries(result?.sku_labels ?? {})), [result?.sku_labels]);
  const actualHorizon = result?.horizon_weeks;
  const rows = aggregateForecast(result?.rows ?? []);
  const historyRows = history.data ? weeklyHistory(history.data, result?.history_end) : [];
  const outlook = forecastOutlook(rows, historyRows);
  const peak = busiestWeek(rows);
  const confidenceSkus = confidence.data?.skus ?? [];
  const heroState: HeroState = rows.length ? "ready" : runError || run.refreshError ? "failed" : run.isPending ? "loading"
    : run.generating || run.waitingForOtherIndustry ? "generating" : "empty";
  const coverageText = result?.omitted_count == null ? "coverage not recorded" : `${fmtCompact(result.omitted_count)} not`;

  return (
    <div className="space-y-2.5" data-industry={industry}>
      {result && (
        <ForecastAreaActions>
        <div role="group" aria-label="Export" className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.forecastXlsx(industry).catch(() => toast.error("Export failed"))}>Excel</Button>
          <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.signalsCsv(industry).catch(() => toast.error("Export failed"))}>Signals CSV</Button>
        </div>
        </ForecastAreaActions>
      )}

      <StepSection step={1} title="The answer" hideTitle>
        <ForecastHero
          sourceLabel={runSourceLabel(result, { isPending: run.isPending, isError: run.isError })}
          meta={result ? `${weeksText(actualHorizon ?? 0)} · saved ${fmtRelative(result.completed_at)} · ${fmtCompact(result.total_skus)} SKUs forecast, ${coverageText}` : undefined}
          state={heroState}
          stateTitle={runError ? "The saved forecast could not be loaded" : run.refreshError ? "The forecast could not be generated"
            : heroState === "generating" ? "Your forecast is being made" : heroState === "loading" ? "Reading the saved forecast…" : "No forecast to display"}
          stateReason={runError ?? run.refreshError ?? (heroState === "empty" ? "Import sufficient sales history, then use Refresh forecast to generate a real forecast." : undefined)}
          units={outlook.expected}
          weeks={rows.length}
          lede={<ChangeLede change={describeChange(outlook.change, rows.length, history.isError, history.isPending)} peak={peak} />}
          chart={<ForecastChart rows={rows} history={historyRows} height={260} unitLabel="units / week" compact rangeDescription={RANGE_NOTE} />}
          facts={[
            { label: "Busiest week", icon: <Calendar size={14} aria-hidden="true" />, value: peak ? `${fmtNumber(Math.round(peak.units))} units` : null, note: peak ? `w/c ${weekStartLabel(peak.date)}` : undefined },
            { ...confidenceFact({ isPending: confidence.isPending, isError: confidence.isError, skus: confidenceSkus }), icon: <Gauge size={14} aria-hidden="true" /> },
            { label: "Horizon", icon: <Clock size={14} aria-hidden="true" />, value: actualHorizon ? weeksText(actualHorizon) : null,
              note: actualHorizon === recommendedWeeks ? `recommended for ${displayName}` : `${recommendedWeeks} weeks recommended for ${displayName}` },
          ]}
          notice={historyGapText(result?.history_end, result?.bridged_weeks, result?.first_forecast_week) ?? undefined}
          primaryAction={<WinButton winLabel="You're ahead of demand" className="w-full" onClick={() => navigate("/workspace/buying-sheet")}>Plan my next order</WinButton>}
          status={<>
            <ForecastRunStatus forecast={result} stale={run.stale} refreshing={run.refreshing} generating={run.generating}
              queued={run.refreshStatus?.status === "pending"} waitingForOtherIndustry={run.waitingForOtherIndustry} error={run.refreshError} />
            {(run.refreshError || runError) && <Button variant="secondary" size="sm" onClick={() => { void run.refetch(); run.requestRefresh(); }}>Retry forecast</Button>}
          </>}
        />
      </StepSection>

      {result && (
        <StepSection step={2} title="Product by product" hint="Each SKU's forecast, and which to order or move">
          <ForecastBoard onRefreshForecast={() => run.requestRefresh()} />
        </StepSection>
      )}

      <StepSection step={result ? 3 : 2} title="Settings and fine print" hint="Horizon, confidence, skipped SKUs and how to read the range">
        <div className="space-y-2">
          <Disclosure title="Forecast settings" summary={`${weeksText(horizon)} · ${result ? source.short : "Chronos zero-shot (pretrained model)"}`} persistKey="forecasts.settings">
            <div className="space-y-2.5">
              <div>
                <p className="t-label mb-2">Forecast horizon</p>
                <SegmentedControl label="Forecast horizon" value={String(horizon)} onChange={(v) => setHorizon(Number(v))}
                  options={presets.map(({ label, weeks, recommended }) => ({ value: String(weeks), label: recommended ? `${label} · recommended` : label }))} />
                <p className="mt-2 text-xs text-content-subtle">{INDUSTRY_HORIZON_HINT[industry]}</p>
              </div>
              <div>
                <p className="t-label mb-2">Model</p>
                <p className="max-w-xl text-xs text-content-muted">{describeSource(result?.source ?? "chronos_zero_shot").detail}</p>
              </div>
              <Button icon={run.refreshing ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                loading={run.refreshing} onClick={() => run.requestRefresh()}>
                {run.refreshing ? "Refreshing…" : "Refresh forecast"}
              </Button>
            </div>
          </Disclosure>
          {result && (
            <Disclosure title="How sure is each SKU?" summary="Confidence by SKU" persistKey="forecasts.confidence">
              <ForecastConfidencePanel />
            </Disclosure>
          )}
          {omitted.length > 0 && (
            <Disclosure title={`SKUs not forecast (${omitted.length})`} summary="And why" persistKey="forecasts.omitted">
              <Table caption="SKUs not forecast" density="compact" rowKey={(o) => o.sku_id} data={omitted}
                columns={[{ key: "sku", header: "SKU", rowHeader: true, render: (o) => <span className="font-mono">{skuLookup.get(o.sku_id)?.code ?? o.sku_id}</span> },
                  { key: "why", header: "Reason", render: (o) => omissionReason(o) }]} />
            </Disclosure>
          )}
          <Disclosure title="How to read the range" summary="Model, history used, what the shading means" persistKey="forecasts.range">
            <div className="space-y-2 text-sm text-content-muted">
              <p>{source.detail}</p>
              {result?.history_end && <p>History used: complete weeks before {result.history_end} (weeks start Monday, UTC).</p>}
              <p>Chronos has not been shown to beat simple baselines on every SKU. Validate forecasts against your own sales before relying on them.</p>
              <p>{result?.source === "hybrid-trend-fused"
                ? "Trend-adjusted forecast from a completed Hybrid run."
                : <>No external signals are applied to this forecast. Trend and signal adjustment happen only in the <Link to="/workspace/forecasts/hybrid" className="font-medium text-accent underline underline-offset-2">Hybrid tab</Link>.</>}</p>
              <QuantileGuide />
            </div>
          </Disclosure>
        </div>
      </StepSection>
    </div>
  );
};

