import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Play, RefreshCw, Sparkles, TrendingDown, TrendingUp } from "@/components/ui/icons";
import clsx from "clsx";
import toast from "react-hot-toast";
import { hybridForecastApi } from "@/api/hybridForecast";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { FilterBar } from "@/components/ui/FilterBar";
import { MetricTile } from "@/components/ui/MetricTile";
import { Section } from "@/components/ui/Section";
import { UnavailableState } from "@/components/ui/StateViews";
import { ChartFrame, ChartLegend } from "@/components/charts/kit";
import { Input } from "@/components/ui/Input";
import { ScenarioBands } from "@/components/charts/ScenarioBands";
import { TrendPanel } from "@/components/signals/TrendPanel";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtCompact } from "@/utils/format";
import { getErrorMessage } from "@/utils/errors";
import { ForecastExplainer } from "@/components/charts/ForecastExplainer";
import { ForecastChangeExplanation } from "@/components/charts/ForecastChangeExplanation";
import type { HybridForecast } from "@/types/api";

const STAGE_LABEL: Record<string, string> = {
  queued: "Queued — waiting for a worker…",
  data: "Loading SKUs…",
  fit: "Running ML baseline (Chronos)…",
  ensemble: "Fusing trend signals…",
  validate: "Preparing scenario summary…",
  persist: "Finalizing…",
};


export const HybridForecastsPage = () => {
  const industry = useWorkspaceIndustry();
  const [horizon, setHorizon] = useState(12);
  const [result, setResult] = useState<HybridForecast | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [staleQueue, setStaleQueue] = useState(false);
  const { subscribe } = useWebSocket();

  // If a run is still only "queued" after a while, no worker is consuming the
  // job — surface that instead of spinning forever with no explanation.
  useEffect(() => {
    setStaleQueue(false);
    if (!runId || stage !== "queued") return;
    const t = window.setTimeout(() => setStaleQueue(true), 40_000);
    return () => window.clearTimeout(t);
  }, [runId, stage]);

  // Enqueue a run; the actual compute happens in the background worker.
  const start = useMutation({
    mutationFn: () =>
      hybridForecastApi.create({
        horizon_weeks: horizon,
        include_alerts: false,
      }),
    onSuccess: ({ run_id }) => {
      setResult(null);
      setStage("queued");
      setRunId(run_id);
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Could not start forecast"));
    },
  });

  // Fallback: poll the run status until it reaches a terminal state. This covers
  // the case where the WebSocket is disconnected. refetchInterval stops once
  // the run completes/fails (or when there's no active run).
  const { data: runStatus } = useQuery({
    queryKey: ["hybridRun", runId],
    enabled: !!runId,
    queryFn: () => hybridForecastApi.get(runId!),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "completed" || s === "failed" ? false : 3000;
    },
  });

  // Primary: react to live WebSocket events for this run (instant, no polling lag).
  useEffect(() => {
    if (!runId) return;
    return subscribe((event) => {
      if ((event.data as { run_id?: string })?.run_id !== runId) return;
      if (event.type === "forecast.run.progress") {
        setStage((event.data as { stage?: string }).stage ?? null);
      } else if (event.type === "forecast.run.completed") {
        void hybridForecastApi.get(runId).then((s) => {
          if (s.result) finishRun(s);
        });
      } else if (event.type === "forecast.run.failed") {
        const err = (event.data as { error?: string }).error;
        toast.error(err ?? "Hybrid forecast failed");
        setRunId(null);
        setStage(null);
      }
    });
     
  }, [runId, subscribe]);

  // React to the polling fallback reaching a terminal state.
  const finishedRef = useRef<string | null>(null);
  function finishRun(s: { run_id: string; result: HybridForecast | null; error: string | null }) {
    if (finishedRef.current === s.run_id) return; // de-dupe WS + poll both firing
    finishedRef.current = s.run_id;
    if (s.result) {
      setResult(s.result);
      toast.success(
        `Trend scenario generated for ${s.result.series.length} SKUs`,
      );
    } else if (s.error) {
      toast.error(s.error);
    }
    setRunId(null);
    setStage(null);
  }
  useEffect(() => {
    if (runStatus?.status === "completed" || runStatus?.status === "failed") {
      finishRun(runStatus);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runStatus?.status]);

  // Busy whenever we're enqueueing or a run is in flight.
  const busy = start.isPending || (!!runId && finishedRef.current !== runId);

  const accent = "var(--chart-forecast)";
  const visibleSeries = result?.series.slice(0, 6) ?? [];

  return (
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
  );
};
