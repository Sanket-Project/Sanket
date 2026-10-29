import { PageHeader } from "@/components/ui/PageHeader";
import { useState, useMemo, useEffect, useRef } from "react";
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
  ChevronUp,
  RefreshCw,
} from "@/components/ui/icons";
import toast from "react-hot-toast";
import clsx from "clsx";
import { format, parseISO } from "date-fns";
import { exportApi } from "@/api/export";
import { forecastsApi } from "@/api/forecasts";
import { locationsApi } from "@/api/locations";
import { Button } from "@/components/ui/Button";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { ChartLegend } from "@/components/charts/kit";
import { ForecastConfidencePanel } from "@/components/charts/ForecastConfidencePanel";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { usePersistedForecast } from "@/hooks/usePersistedForecast";
import { ForecastRunStatus } from "@/components/charts/ForecastRunStatus";
import { SKUS_PER_PAGE, describeSource, omissionReason } from "@/utils/forecastPresentation";
import { industryDisplay } from "@/utils/colors";
import { fmtCompact } from "@/utils/format";
import type { ForecastRow, IndustryCode } from "@/types/api";
import { periodProjectionApi } from "@/api/periodProjection";
import { AverageSalesProjection } from "@/components/charts/AverageSalesProjection";
import { PageLoader } from "@/components/ui/Spinner";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import { Table, type Column } from "@/components/ui/Table";
import { Drawer } from "@/components/ui/Drawer";
import { Section } from "@/components/ui/Section";
import { ErrorState, LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";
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
// Forecast shape summary (ordering also requires inventory and lead times).
// ─────────────────────────────────────────────────────────────────────────────
function getForecastSummary(rows: ForecastRow[]) {
  const p50s = rows.map((r) => r.p50);
  const p90s = rows.map((r) => r.p90);
  const p10s = rows.map((r) => r.p10);
  const avgP50 = p50s.reduce((a, b) => a + b, 0) / (p50s.length || 1);
  const trend = p50s[p50s.length - 1] - p50s[0];
  const trendPct = (trend / (p50s[0] || 1)) * 100;
  const uncertaintyRatio = (Math.max(...p90s) - Math.min(...p10s)) / (avgP50 || 1);

  const rising  = trendPct > 5;
  const falling = trendPct < -5;
  const wideband = uncertaintyRatio > 0.45;

  if (rising && wideband) {
    return {
      badge: "Projected demand rising · wide range",
      dotCls: "bg-amber-400",
      message: "The median forecast rises across this window, with a wide forecast range. Review stock coverage and lead times in Decisions before choosing an order.",
    };
  }
  if (rising) {
    return {
      badge: "Projected demand rising",
      dotCls: "bg-emerald-500",
      message: "The median forecast rises across this window. Review stock coverage and lead times in Decisions before choosing an order.",
    };
  }
  if (falling) {
    return {
      badge: "Projected demand falling",
      dotCls: "bg-rose-500",
      message: "The median forecast falls across this window. Ordering needs also depend on stock coverage and lead times; review Decisions.",
    };
  }
  return {
    badge: "Projected median broadly flat",
    dotCls: "bg-surface-3",
    message: "The median forecast changes little across this window. This does not establish whether stock is sufficient; review coverage and lead times in Decisions.",
  };
}

/** Single SKU forecast card: the shared forecast chart plus a plain-language summary. */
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

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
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
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [locationSku, setLocationSku] = useState("");
  const [locationSearch, setLocationSearch] = useState("");
  const [pageRun, setPageRun] = useState<string | undefined>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const run = usePersistedForecast({ horizon, offset: page * SKUS_PER_PAGE, search, runId: page ? pageRun : undefined });
  const locationCatalog = useQuery({
    queryKey: ["forecast-location-skus", industry, locationSearch],
    queryFn: () => forecastsApi.latest({ view: "skus", limit: 100, search: locationSearch }),
    retry: false,
  });
  const result = run.data;
  const currentResult = result;
  const source = describeSource(result?.source);
  const runError = run.isError ? getErrorMessage(run.error, "Saved forecast could not be loaded.") : null;
  const omitted = result?.omitted ?? [];
  const skuLookup = useMemo(() => new Map(Object.entries(result?.sku_labels ?? {})), [result?.sku_labels]);
  const locationSkuLookup = useMemo(() => new Map(Object.entries(locationCatalog.data?.forecast?.sku_labels ?? {})), [locationCatalog.data?.forecast?.sku_labels]);
  const totalSkus = result?.total_skus ?? 0;
  const actualHorizon = result?.horizon_weeks;
  const completedRun = run.refreshStatus?.status === "completed" ? run.refreshStatus.base_run_id : null;
  const refreshId = run.refreshStatus?.id;
  const refreshState = run.refreshStatus?.status;
  const observedActiveRefresh = useRef<string | undefined>();
  useEffect(() => {
    if (refreshState === "pending" || refreshState === "running") {
      observedActiveRefresh.current = refreshId;
    } else if (refreshState === "completed") {
      const justCompleted = refreshId === observedActiveRefresh.current;
      observedActiveRefresh.current = undefined;
      if (justCompleted && page > 0 && completedRun && pageRun && completedRun !== pageRun) {
        setPage(0);
        setPageRun(undefined);
        setLocationSku("");
      }
    } else if (refreshState === "failed") {
      observedActiveRefresh.current = undefined;
    }
  }, [page, pageRun, completedRun, refreshId, refreshState]);

  // Group rows by sku_id
  const grouped = useMemo(() => {
    if (!currentResult) return [];
    const map = new Map<string, ForecastRow[]>();
    currentResult.rows.forEach((r) => {
      const list = map.get(r.sku_id) ?? [];
      list.push(r);
      map.set(r.sku_id, list);
    });
    // Every SKU in the response, in a stable order; the page shows them in pages.
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ca = skuLookup.get(a)?.code ?? a;
      const cb = skuLookup.get(b)?.code ?? b;
      return ca.localeCompare(cb, undefined, { numeric: true });
    });
  }, [currentResult, skuLookup]);
  const pageCount = Math.max(1, Math.ceil(totalSkus / SKUS_PER_PAGE));
  const pageStart = page * SKUS_PER_PAGE;
  const visible = grouped;

  const handleHorizonChange = (w: number) => {
    setHorizon(w);
  };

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
            <SegmentedControl label="Forecast horizon" value={String(horizon)} onChange={(v) => handleHorizonChange(Number(v))}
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
              onClick={() => { setPage(0); setPageRun(undefined); run.requestRefresh(); }}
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


          {/* Per-SKU Charts */}
          <Section title="By location" divider={false}>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-72 max-w-full"><Input type="search" label="Find a SKU" aria-label="Location forecast SKU search" value={locationSearch} onChange={(e) => setLocationSearch(e.target.value)} placeholder="Search product or SKU" /></div>
              <Select size="sm" className="w-72 max-w-full" aria-label="Location forecast SKU" value={locationSku} onChange={(e) => setLocationSku(e.target.value)}
                options={[{ value: "", label: "Choose SKU" }, ...Array.from(locationSkuLookup.entries()).map(([id, label]) => ({ value: id, label: `${label.code} · ${label.name}` }))]} />
            </div>
            {locationSku && <div className="mt-4"><LocationForecastView skuId={locationSku} runId={result?.run_id} /></div>}
          </Section>
          <div>
            <h2 className="t-section mb-3">Expected demand by SKU</h2>
            <div className="mb-3 max-w-md"><Input type="search" label="Search forecasts" aria-label="Search forecasts" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); setPageRun(undefined); }} placeholder="Product name or SKU" /></div>
            <div className="mb-3 flex items-center justify-between text-xs text-content-muted">
              <span>
                Showing {grouped.length ? pageStart + 1 : 0}–{Math.min(pageStart + SKUS_PER_PAGE, totalSkus)} of {totalSkus} SKUs
              </span>
              {pageCount > 1 && (
                <span className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" aria-label="Previous page" disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}>Previous</Button>
                  <span>Page {page + 1} of {pageCount}</span>
                  <Button variant="secondary" size="sm" aria-label="Next page" disabled={page >= pageCount - 1}
                    onClick={() => { setPageRun(result?.run_id); setPage((p) => Math.min(pageCount - 1, p + 1)); }}>Next</Button>
                </span>
              )}
            </div>
            <div className="mb-4"><ChartLegend items={[{ label: "Expected demand", color: "var(--chart-forecast)", style: "dashed" }, { label: "80% model interval (coverage not validated)", color: "var(--chart-forecast)", style: "band" }]} /></div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {visible.map(([skuId, rows]) => {
                const skuInfo = skuLookup.get(skuId);
                const codeToShow = skuInfo?.code || skuId;
                const labelToShow = skuInfo?.name || codeToShow;
                return (
                  <SkuForecastChart
                    key={skuId}
                    skuId={skuId}
                    skuCode={codeToShow !== skuId ? codeToShow : undefined}
                    skuLabel={labelToShow}
                    rows={rows}
                  />
                );
              })}
            </div>
          </div>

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
