import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { Input } from "@/components/ui/Input";
import { ForecastBoard } from "@/components/forecast-board/ForecastBoard";
import { TrendPanel } from "@/components/signals/TrendPanel";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtCompact, fmtDateTime, fmtNumber } from "@/utils/format";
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
  const [runId, setRunId] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [staleQueue, setStaleQueue] = useState(false);
  const { subscribe } = useWebSocket();
  const client = useQueryClient();
  const saved = useQuery({ queryKey: ["hybrid-latest", industry], queryFn: () => hybridForecastApi.latest(), retry: false });
  const run = saved.data?.run ?? null;
  const result = run?.result ?? null;
  const reload = () => Promise.all([
    client.invalidateQueries({ queryKey: ["hybrid-latest"] }),
    client.invalidateQueries({ queryKey: ["forecast-board"] }),
  ]);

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
      void reload();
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

  return (
    <div className="space-y-6" data-industry={industry}>
      <PageHeader eyebrow={<><Sparkles size={14} aria-hidden="true" /> Trend-fused scenario</>} title="Hybrid Forecasts"
        description="Scenario only: recent signals adjust the historical baseline using hand-set assumptions. These changes have not been validated to improve accuracy and do not generate shortage alerts." />
      <details className="rounded-2xl border border-line bg-surface p-4">
        <summary className="focus-ring cursor-pointer rounded text-sm font-medium text-content">How to read these forecasts</summary>
        <div className="mt-4"><ForecastExplainer /></div>
      </details>

      <Section title="Trend scenario setup" description="Explore assumed changes to the baseline. Use validated forecasts and current stock for ordering decisions.">
        <FilterBar label="Scenario run controls" filters={<>
          <div className="w-44"><Input type="number" min={1} max={52} label="Forecast horizon (weeks)" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} /></div>
          <div className="w-44"><Input label="Industry scope" value={industry} readOnly className="capitalize" /></div>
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

      {saved.isError && !busy && <ErrorState title="The saved scenario could not be loaded" retryLabel="Retry scenario" onRetry={() => void saved.refetch()} />}
      {saved.isLoading && <LoadingState variant="card" label="Loading saved scenario" />}

      {run && result && !busy && (<>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="flex flex-wrap items-center gap-2 text-sm text-content">
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-content-muted">Unvalidated scenario</span>
            Trend signals moved every SKU by the same {`${result.explanation.median_shift_pct >= 0 ? "+" : ""}${(result.explanation.median_shift_pct * 100).toFixed(1)}%`}.
          </p>
          <p className="mt-1 text-xs text-content-muted">
            Advice on these cards still comes from your normal forecast. Covers {fmtNumber(run.series_count)} SKUs over {run.horizon_weeks} weeks.{run.completed_at ? ` Run on ${fmtDateTime(run.completed_at)}.` : ""}
          </p>
        </div>
        <details className="rounded-2xl border border-line bg-surface p-4">
          <summary className="focus-ring cursor-pointer rounded text-sm font-medium text-content">How trends changed this forecast</summary>
          <div className="mt-4 space-y-6">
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
                    hint={<><span className="block">Combined across SKUs · {result.horizon_weeks} weeks</span><span className="mt-2 block italic">“{s.narrative}”</span></>} />;
                })}
              </div>
            </div>
          </div>
        </details>
        <ForecastBoard source="hybrid" />
        {result.alerts_generated > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="text-content"><strong className="font-medium">{result.alerts_generated} {result.alerts_generated === 1 ? "alert" : "alerts"} raised.</strong> Planners should check Shortage Alerts.</p>
            <Link to="/workspace/alerts" className="focus-ring inline-flex items-center gap-1.5 rounded text-sm font-medium text-accent">Open shortage alerts<ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        )}
      </>)}

      {saved.isSuccess && !result && !busy && (
        <UnavailableState title="No hybrid projections yet"
          reason="Explore how assumed signal adjustments change the baseline: P10/P50/P90 bands, signal adjustment and scenario review. These scenarios have not demonstrated improved forecast accuracy." />
      )}
    </div>
  );
};
