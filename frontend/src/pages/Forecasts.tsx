import { PageHeader } from "@/components/ui/PageHeader";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Play,
  Download,
  Sprout,
  Cpu,
  Shirt,
  Pill,
  Wrench,
  BarChart2,
  Layers,
  Clock,
  AlertCircle,
  ChevronDown,
  RefreshCw,
} from "@/components/ui/icons";
import toast from "react-hot-toast";
import { exportApi } from "@/api/export";
import { Button } from "@/components/ui/Button";
import { ForecastBoard } from "@/components/forecast-board/ForecastBoard";
import { ForecastConfidencePanel } from "@/components/charts/ForecastConfidencePanel";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { usePersistedForecast } from "@/hooks/usePersistedForecast";
import { ForecastRunStatus } from "@/components/charts/ForecastRunStatus";
import { describeSource, omissionReason } from "@/utils/forecastPresentation";
import { industryDisplay } from "@/utils/colors";
import { fmtCompact } from "@/utils/format";
import type { IndustryCode } from "@/types/api";
import { periodProjectionApi } from "@/api/periodProjection";
import { AverageSalesProjection } from "@/components/charts/AverageSalesProjection";
import { PageLoader } from "@/components/ui/Spinner";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Table } from "@/components/ui/Table";
import { Drawer } from "@/components/ui/Drawer";
import { Section } from "@/components/ui/Section";
import { ErrorState, UnavailableState } from "@/components/ui/StateViews";
import { MetricTile } from "@/components/ui/MetricTile";
import { useAuthStore } from "@/stores/auth";

// ─────────────────────────────────────────────────────────────────────────────
// Industry config
// ─────────────────────────────────────────────────────────────────────────────
const INDUSTRY_ICONS: Record<IndustryCode, React.ReactNode> = {
  agrocenter: <Sprout size={18} />,
  electronics: <Cpu size={18} />,
  fashion: <Shirt size={18} />,
  pharma: <Pill size={18} />,
  hardware: <Wrench size={18} />,
};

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
        <div key={label} className="rounded-xl border border-line bg-surface p-4">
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
  if (query.isError && method !== "model") return <div className="space-y-6">
    <PageHeader title="Demand Forecasts" description="Expected demand by SKU, with a restrained range showing likely variation." />
    <ErrorState title="Forecast methods could not be loaded" message="The report-based projection did not respond. You can retry, or open the Chronos model forecast directly." retryLabel="Retry methods" onRetry={() => void query.refetch()} />
    <div className="flex justify-center"><Button variant="secondary" onClick={() => setMethod("model")}>Open Chronos model</Button></div>
  </div>;
  if (query.data?.status !== "available") return <ChronosForecastPage />;
  return <div className="space-y-5">
    <SegmentedControl label="Forecast method" value={method === "model" ? "model" : "average"} onChange={setMethod}
      options={[{ value: "average", label: "Average-sales projection" }, { value: "model", label: "Chronos model" }]} />
    {method === "model" ? <ChronosForecastPage /> : <AverageSalesProjection />}
  </div>;
}

const ChronosForecastPage = () => {
  const industry = useWorkspaceIndustry();
  const displayName = industryDisplay[industry];
  const icon = INDUSTRY_ICONS[industry];
  const presets = HORIZON_PRESETS[industry];
  const defaultHorizon = presets.find((p) => p.recommended)?.weeks ?? presets[1].weeks;

  const [horizon, setHorizon] = useState(defaultHorizon);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const run = usePersistedForecast({ horizon });
  const result = run.data;
  const currentResult = result;
  const source = describeSource(result?.source);
  const runError = run.isError ? getErrorMessage(run.error, "Saved forecast could not be loaded.") : null;
  const omitted = result?.omitted ?? [];
  const skuLookup = useMemo(() => new Map(Object.entries(result?.sku_labels ?? {})), [result?.sku_labels]);
  const totalSkus = result?.total_skus ?? 0;
  const actualHorizon = result?.horizon_weeks;

  return (
    <div className="space-y-4 animate-fade-in" data-industry={industry}>

      {/* ── Page Header ── */}
      <PageHeader eyebrow={<>{icon} {displayName}</>} title="Demand Forecasts"
        description="Expected demand by SKU, with a restrained range showing likely variation. Start with the recommendation; open settings only when you need them."
        actions={currentResult && <>
          <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.forecastXlsx(industry).catch(() => toast.error("Export failed"))}>Excel</Button>
          <Button variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => exportApi.signalsCsv(industry).catch(() => toast.error("Export failed"))}>Signals CSV</Button>
        </>} />

      <ForecastRunStatus forecast={result} stale={run.stale} refreshing={run.refreshing} generating={run.generating} queued={run.refreshStatus?.status === "pending"} waitingForOtherIndustry={run.waitingForOtherIndustry} error={run.refreshError} />
      {(run.refreshError || runError) && <Button variant="secondary" onClick={() => { void run.refetch(); run.requestRefresh(); }}>Retry forecast</Button>}
      {/* ── Error: say what the service said, never a blank page ── */}
      {runError && <ErrorState title="Saved forecast could not be loaded" message={runError} />}

      {/* ── What produced this result (from the response, never assumed) ── */}
      {currentResult && (
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-line bg-surface p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug text-content">
              {source.short} · Saved forecast: {actualHorizon} weeks · {displayName}
            </p>
            <p className="mt-1 text-xs text-content-muted">
              {result?.source === "hybrid-trend-fused" ? "Trend-adjusted forecast from a completed Hybrid run." : <>No external signals applied to this forecast — trend and signal adjustment happen only in <Link to="/workspace/forecasts/hybrid" className="font-medium text-accent underline underline-offset-2">Hybrid forecasts</Link>.</>}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setDetailsOpen(true)}>Run details</Button>
        </div>
      )}
      <Drawer open={detailsOpen} onClose={() => setDetailsOpen(false)} title="Run details" description={`${source.short} · ${actualHorizon ?? "—"} weeks · ${displayName}`} width="lg">
        <div className="space-y-6">
          <Section title="Model" divider={false}>
            <p className="t-body">{source.detail}</p>
            {result?.history_end && <p className="t-body mt-2">History used: complete weeks before {result.history_end} (weeks start Monday, UTC).</p>}
          </Section>
          <Section title="How uncertainty is shown"><QuantileGuide /></Section>
        </div>
      </Drawer>

      {/* ── Configure Run ── */}
      <details className="group rounded-2xl border border-line bg-surface px-5 py-4">
        <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-4 rounded">
          <span><span className="flex items-center gap-2 text-sm font-medium text-content"><BarChart2 size={15} aria-hidden="true" className="text-accent" />Forecast settings</span><span className="mt-1 block text-xs text-content-muted">{horizon} weeks · {result ? source.short : "Chronos zero-shot (pretrained model)"}</span></span>
          <ChevronDown size={16} aria-hidden="true" className="text-content-subtle transition-transform duration-base ease-standard group-open:rotate-180" />
        </summary>
        <div className="mt-5 space-y-5 border-t border-line pt-4">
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
          <div className="flex items-center gap-3 pt-1">
            <Button
              icon={run.refreshing ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              loading={run.refreshing}
              onClick={() => run.requestRefresh()}
            >
              {run.refreshing ? "Refreshing…" : "Refresh forecast"}
            </Button>
          </div>
        </div>
      </details>

      {/* ── Results ── */}
      {!currentResult ? (
        <UnavailableState title="No forecast to display" reason="Import sufficient sales history, then use Refresh forecast to generate a real forecast." />
      ) : (
        <div className="space-y-5">
          <p className="text-sm text-content-muted">
            Chronos has not been shown to beat simple baselines on every SKU. Validate forecasts
            against your own sales before relying on them.
          </p>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <MetricTile label="SKUs forecast" provenance="recorded" icon={<Layers size={16} aria-hidden="true" />} value={fmtCompact(totalSkus)} hint="SKUs in the saved run" />
            <MetricTile label="Not forecast" provenance="recorded" icon={<AlertCircle size={16} aria-hidden="true" />}
              value={result?.omitted_count == null ? null : fmtCompact(result.omitted_count)} unavailableReason="Coverage was not recorded for this run"
              hint={result?.omitted_count ? "See recorded omissions below" : "No omissions recorded"} />
            <MetricTile label="Horizon" provenance="recorded" icon={<Clock size={16} aria-hidden="true" />} value={actualHorizon ?? null} unit="weeks" hint="Saved forecast horizon" />
            <MetricTile label="Model" provenance="recorded" icon={<BarChart2 size={16} aria-hidden="true" />} value={source.short} hint={source.isModel ? "As reported by the forecast service" : "Not a model forecast"} />
          </div>

          <ForecastBoard onRefreshForecast={() => run.requestRefresh()} />

          {omitted.length > 0 && <Section title={`${omitted.length} SKU${omitted.length === 1 ? "" : "s"} not forecast`}>
            <Table caption="SKUs not forecast" density="compact" rowKey={(o) => o.sku_id} data={omitted}
              columns={[{ key: "sku", header: "SKU", rowHeader: true, render: (o) => <span className="font-mono">{skuLookup.get(o.sku_id)?.code ?? o.sku_id}</span> },
                { key: "why", header: "Reason", render: (o) => omissionReason(o) }]} />
          </Section>}

          {/* The confidence drill-down follows the forecast itself, so the
              planner sees the answer before the model diagnostics. */}
          <ForecastConfidencePanel />
        </div>
      )}
    </div>
  );
};
