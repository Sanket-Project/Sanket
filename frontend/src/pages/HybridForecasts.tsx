import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Play, RefreshCw, Sparkles, TrendingDown, TrendingUp } from "@/components/ui/icons";
import clsx from "clsx";
import toast from "react-hot-toast";
import { hybridForecastApi } from "@/api/hybridForecast";
import { industryApi } from "@/api/industry";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { FilterBar } from "@/components/ui/FilterBar";
import { MetricTile } from "@/components/ui/MetricTile";
import { StepSection } from "@/components/ui/StepSection";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ForecastHero, type HeroState } from "@/components/forecast/ForecastHero";
import { weeksText } from "@/components/charts/forecastAggregate";
import { useRouteIntent } from "@/hooks/useRouteIntent";
import { ForecastBoard } from "@/components/forecast-board/ForecastBoard";
import { TrendPanel } from "@/components/signals/TrendPanel";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtCompact, fmtDateTime, fmtNumber } from "@/utils/format";
import { getErrorMessage } from "@/utils/errors";
import { ForecastExplainer } from "@/components/charts/ForecastExplainer";
import { ForecastChangeExplanation } from "@/components/charts/ForecastChangeExplanation";
import { AssumptionsPanel } from "./hybrid/AssumptionsPanel";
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
  const profile = useQuery({ queryKey: ["industry", "profile"], queryFn: industryApi.profile, staleTime: 5 * 60_000 });
  const [horizonInput, setHorizon] = useState<number | null>(null);
  const horizon = horizonInput ?? profile.data?.effective_horizon ?? 12;
  const scopes = useQuery({ queryKey: ["hybrid-scopes", industry], queryFn: hybridForecastApi.scopes, staleTime: 60_000 });
  const [category, setCategory] = useState("");
  const [styleId, setStyleId] = useState("");
  const styleOptions = (scopes.data?.styles ?? []).filter((s) => !category || s.category === category);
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
        ...(category ? { category } : {}),
        ...(styleId ? { product_ids: [styleId] } : {}),
      }),
    onSuccess: ({ run_id }) => {
      setStage("queued");
      setRunId(run_id);
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Could not start forecast"));
    },
  });
  // Quick actions → "Run hybrid forecast": the same as pressing Run scenario, once.
  useRouteIntent("autoRun", () => start.mutate(), !profile.isPending);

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

  const scenarios = result?.scenarios;
  const base = scenarios?.base;
  const signed = (fraction: number) => `${fraction >= 0 ? "+" : ""}${(fraction * 100).toFixed(1)}%`;
  const heroState: HeroState = result && base ? "ready" : saved.isLoading ? "loading" : saved.isError ? "failed" : busy ? "generating" : "empty";
  const showResult = Boolean(run && result && !busy);

  return (
    <div className="space-y-5" data-industry={industry}>
      <StepSection step={1} title="The answer">
        <ForecastHero
          variant="scenario"
          sourceLabel="Hybrid trend-adjusted"
          badge={<span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-200">Scenario · not validated</span>}
          meta={run ? `${weeksText(run.horizon_weeks)} · ${run.completed_at ? `run on ${fmtDateTime(run.completed_at)}` : "run time not recorded"} · ${fmtNumber(run.series_count)} SKUs · ${run.scope ?? "All products"}` : undefined}
          state={heroState}
          stateTitle={heroState === "failed" ? "The saved scenario could not be loaded" : heroState === "loading" ? "Loading the saved scenario…" : heroState === "generating" ? "Running the scenario…" : "No hybrid projections yet"}
          stateReason={heroState === "empty"
            ? "Explore how assumed signal adjustments change the baseline: P10/P50/P90 bands, signal adjustment and scenario review. These scenarios have not demonstrated improved forecast accuracy."
            : undefined}
          units={base?.horizon_total}
          weeks={run?.horizon_weeks}
          lede={result && scenarios && <p>
            Trends move the baseline by {signed(result.explanation.median_shift_pct)}.
            {scenarios.pessimistic && scenarios.optimistic && <> Low scenario {fmtNumber(Math.round(scenarios.pessimistic.horizon_total))} · high scenario {fmtNumber(Math.round(scenarios.optimistic.horizon_total))}.</>}
          </p>}
          notice={<>
            <span className="block">Scenario only: recent signals adjust the baseline using hand-set assumptions. Not validated to improve accuracy; no shortage alerts are raised.</span>
            <span className="mt-1 block">Advice on the product cards still comes from your normal forecast.</span>
          </>}
          facts={[
            { label: "Trend shift", value: result ? signed(result.explanation.median_shift_pct) : null, note: "applied equally to every SKU" },
            { label: "Range change", value: result ? signed(result.explanation.band_change_pct) : null, note: "how much wider the likely range is" },
            { label: "Horizon", value: run ? weeksText(run.horizon_weeks) : null },
          ]}
          primaryAction={<Button icon={<Play size={14} aria-hidden="true" />} loading={busy} onClick={() => start.mutate()} className="w-full justify-center">Run scenario</Button>}
          status={<>
            {busy && (
              <div role="status" aria-live="polite" className="rounded-xl border border-line p-4">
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
            {/* The headline already says the scenario could not be loaded; this only offers the retry. */}
            {saved.isError && !busy && <Button variant="secondary" size="sm" icon={<RefreshCw size={14} aria-hidden="true" />} onClick={() => void saved.refetch()}>Retry scenario</Button>}
          </>}
        />
      </StepSection>

      {showResult && run && result && (
        <>
          <StepSection step={2} title="What the trends changed and why">
            <div className="space-y-6 rounded-2xl p-5 surface-glass">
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
                      hint={<><span className="block">Combined across SKUs · {weeksText(result.horizon_weeks)}</span><span className="mt-2 block italic">“{s.narrative}”</span></>} />;
                  })}
                </div>
              </div>
            </div>
          </StepSection>
          <StepSection step={3} title="Your assumptions">
            <AssumptionsPanel basePath={base?.weekly_path ?? []} horizonWeeks={result.horizon_weeks} industry={industry} />
          </StepSection>
          <StepSection step={4} title="Product by product">
            <ForecastBoard source="hybrid" />
            {result.alerts_generated > 0 && (
              <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <p className="text-content"><strong className="font-medium">{result.alerts_generated} {result.alerts_generated === 1 ? "alert" : "alerts"} raised.</strong> Planners should check Shortage Alerts.</p>
                <Link to="/workspace/alerts" className="focus-ring inline-flex items-center gap-1.5 rounded text-sm font-medium text-accent">Open shortage alerts<ArrowRight size={14} aria-hidden="true" /></Link>
              </div>
            )}
          </StepSection>
        </>
      )}

      <StepSection step={showResult ? 5 : 2} title="Settings and fine print">
        <div className="space-y-2">
          <Disclosure title="Scenario setup" summary={`${weeksText(horizon)} · ${industry}`} persistKey="hybrid.setup">
            <FilterBar label="Scenario run controls" filters={<>
              <div className="w-44"><Input type="number" min={1} max={52} label="Forecast horizon (weeks)" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} /></div>
              <div className="w-48"><Select label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setStyleId(""); if (start.isError) start.reset(); }}
                options={[{ value: "", label: scopes.isError ? "Couldn't load categories" : "All categories" }, ...(scopes.data?.categories ?? []).map((c) => ({ value: c.name, label: `${c.name} (${c.sku_count})` }))]} /></div>
              <div className="w-48"><Select label="Style" value={styleId} onChange={(e) => { setStyleId(e.target.value); if (start.isError) start.reset(); }}
                options={[{ value: "", label: "All styles" }, ...styleOptions.map((s) => ({ value: s.id, label: `${s.name} (${s.sku_count})` }))]} /></div>
              <div className="w-44"><Input label="Industry scope" value={industry} readOnly className="capitalize" /></div>
              <label className="flex h-10 cursor-not-allowed items-center gap-2 text-sm text-content-muted">
                <input type="checkbox" checked={false} disabled title="Operational alerts are disabled for unvalidated scenarios" className="h-4 w-4 rounded border-line-strong accent-[var(--accent)]" />
                Generate shortage alerts
              </label>
            </>} />
            {start.isError && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">{getErrorMessage(start.error, "Could not start forecast")}</p>}
          </Disclosure>
          <Disclosure title="How to read these forecasts" summary="What P10, P50 and P90 mean" persistKey="hybrid.read">
            <ForecastExplainer />
          </Disclosure>
        </div>
      </StepSection>
    </div>
  );
};
