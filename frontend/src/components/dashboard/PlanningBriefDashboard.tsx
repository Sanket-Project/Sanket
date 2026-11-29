import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { BestSellers } from "@/components/dashboard/BestSellers";
import { BuyPlanBrief } from "./BuyPlanBrief";
import { DataHealth } from "./DataHealth";
import { InventorySnapshot } from "./InventorySnapshot";
import { StockAtRisk } from "./StockAtRisk";
import { TopDecision } from "./TopDecision";
import { forecastOutlook, weeklyHistory } from "@/components/dashboard/dashboardData";
import { aggregateForecast, busiestWeek, describeChange, weekStartLabel } from "@/components/charts/forecastAggregate";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { ForecastRunStatus } from "@/components/charts/ForecastRunStatus";
import { ChangeLede } from "@/components/forecast/ChangeLede";
import { ForecastHero, type HeroState } from "@/components/forecast/ForecastHero";
import { confidenceFact, runSourceLabel } from "@/components/forecast/heroFacts";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { PageHeader } from "@/components/ui/PageHeader";
import { StepSection } from "@/components/ui/StepSection";
import { WinButton } from "@/components/ui/WinButton";
import { RefreshCw } from "@/components/ui/icons";
import { decisionsApi } from "@/api/decisions";
import { forecastConfidenceApi } from "@/api/forecasts";
import { dataQualityApi } from "@/api/dataQuality";
import { salesAnalyticsApi } from "@/api/salesAnalytics";
import { inventoryApi } from "@/api/inventory";
import { invalidatePlanningData } from "@/api/planningKeys";
import { useBuyPlan } from "@/hooks/useBuyPlan";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { usePersistedForecast } from "@/hooks/usePersistedForecast";
import { useRouteIntent } from "@/hooks/useRouteIntent";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { getProductImage, useProductImagesStore } from "@/stores/productImages";
import { getErrorMessage } from "@/utils/errors";
import { describeSource } from "@/utils/forecastPresentation";
import { fmtNumber, fmtRelative } from "@/utils/format";

const RANGE_NOTE = "The range adds the lower and upper estimates across products. It is the sum of per-SKU P10–P90 ranges — not a calibrated portfolio interval. Recorded sales use complete Monday–Sunday UTC weeks.";

/** "How it's made", in words, from the saved run's own source. Never assumed. */
function madeOf(source?: string) {
  if (!source) return { value: null, note: "Source not recorded" };
  const described = describeSource(source);
  const value = source === "hybrid-trend-fused" ? "ML model + market trends" : described.isModel ? "Machine-learning model" : "Simple projection";
  // First sentence, without regex lookbehind (a parse error on Safari before 16.4).
  const end = described.detail.indexOf(". ");
  return { value, note: end < 0 ? described.detail : described.detail.slice(0, end + 1) };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The dashboard in the order a planner works: what we predict, what to do about it, then the checks (spec §6). */
export const PlanningBriefDashboard = () => {
  const industry = useWorkspaceIndustry();
  const navigate = useNavigate();
  const images = useProductImagesStore((state) => state.images);
  const { decodeToken } = useAuthStore();
  const { formatPrice } = useFormattedCurrency();
  const queryClient = useQueryClient();
  const decoded = decodeToken();

  const decisions = useQuery({ queryKey: ["decisions", industry, "open"], queryFn: () => decisionsApi.list({ status: "open", limit: 20 }) });
  const forecast = usePersistedForecast({ horizon: 12, view: "summary" });
  // Weekly, to match the weekly forecast buckets (deep audit F4).
  const history = useQuery({ queryKey: ["dashboard-history", industry, "week"], queryFn: () => salesAnalyticsApi.timeseries("week", 84), retry: false });
  const confidence = useQuery({ queryKey: ["forecast-confidence", industry], queryFn: () => forecastConfidenceApi.list(100), retry: false });
  const quality = useQuery({ queryKey: ["data-quality", industry], queryFn: dataQualityApi.report, retry: false });
  const coverage = useQuery({ queryKey: ["inventory-coverage", industry], queryFn: () => inventoryApi.coverage(), retry: false });
  const accept = useMutation({
    mutationFn: (id: string) => decisionsApi.accept(id),
    onSuccess: () => toast.success("Recommendation accepted and added to the ROI ledger"),
    // e.g. 409 for an expired recommendation: say why, never fail silently.
    onError: (e) => toast.error(getErrorMessage(e, "Could not accept the recommendation")),
    onSettled: () => void invalidatePlanningData(queryClient),
  });
  const buyPlan = useBuyPlan();

  // Every panel derives from the same stock and forecast inputs, so they refresh together (deep audit F9).
  const refreshBrief = () => {
    void invalidatePlanningData(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["dashboard-top-products"] });
    forecast.requestRefresh();
  };
  // Quick actions → "Refresh dashboard brief".
  useRouteIntent("refreshBrief", refreshBrief);

  // Any ready plan answers "what to buy", including "nothing", so the card stops asking for data it has.
  const buyPlanReady = buyPlan.data?.state === "ready" && Boolean(buyPlan.data.summary);
  const decisionsFailed = decisions.isError;
  const open = decisions.data?.decisions ?? [];
  const openTotal = decisions.data?.total ?? open.length;
  const primary = open[0];
  const totals = decisions.data?.totals;
  const confidenceSkus = confidence.data?.skus ?? [];
  const lowConfidenceSkus = confidenceSkus.filter((s) => s.band === "low" || s.band === "insufficient").length;
  const coverageSkus = coverage.data?.skus ?? [];
  const leadTimeAssumed = coverageSkus.filter((s) => s.lead_time_assumed).length;
  const lowCover = coverageSkus.filter((s) => s.sku_wide?.status === "critical" || s.sku_wide?.status === "low").length;
  const warnings = quality.data?.issues_found;
  const stockoutRisk = Math.max(totals?.critical ?? 0, open.filter((decision) => {
    const cover = decision.inputs?.days_of_cover;
    return typeof cover === "number" && typeof decision.inputs.lead_time_days === "number" && cover <= decision.inputs.lead_time_days;
  }).length);
  const fmt = (value: number) => formatPrice(value, totals?.currency ?? "INR", { compact: true });

  const historyRows = history.data ? weeklyHistory(history.data) : [];
  const hasHistory = historyRows.some((point) => point.actual !== null);
  const forecastRows = aggregateForecast(forecast.data?.rows ?? []);
  const outlook = forecastOutlook(forecastRows, historyRows);
  const weeks = forecastRows.length;
  const peak = busiestWeek(forecastRows);
  const firstRunGoing = forecast.generating || forecast.waitingForOtherIndustry || forecast.refreshStatus?.status === "pending";
  // Same order as the former Expected demand tile: a failed or running forecast is never shown as missing data.
  const heroState: HeroState = forecastRows.length ? "ready"
    : forecast.isError || forecast.refreshError ? "failed"
    : forecast.isPending ? "loading"
    : firstRunGoing ? "generating"
    : "empty";
  const heroCopy = forecast.isError ? { title: "The saved forecast could not be loaded", reason: "Open Forecasts to retry. No substitute prediction is shown." }
    : forecast.refreshError ? { title: "The forecast could not be generated", reason: `${forecast.refreshError}. No substitute prediction is shown.` }
    : heroState === "generating" ? { title: "Your first forecast is being made", reason: "It appears here when it finishes." }
    : heroState === "loading" ? { title: "Reading the saved forecast…", reason: "Checking for a saved forecast." }
    : hasHistory ? { title: "No forecast yet", reason: "Your sales history is in. The first forecast starts on its own — open Forecasts to watch it or start it now." }
    : { title: "No forecast yet", reason: "Upload sales history to begin." };
  const how = madeOf(forecast.data?.source);
  const metaWeeks = weeks || forecast.data?.horizon_weeks || 0;
  const productImage = primary ? getProductImage(primary.sku_id, industry, images, primary.sku_code ?? undefined) : null;
  const plannerName = (decoded?.name as string | undefined)?.split(" ")[0] ?? "Sanket";
  const stockSummary = coverage.isError ? "Inventory unavailable" : coverage.isPending ? "Checking stock…"
    : `${fmtNumber(lowCover)} SKU${lowCover === 1 ? "" : "s"} low on cover`;
  const toReview = (warnings ?? 0) + lowConfidenceSkus;
  // "No warnings" only when both checks ran and found nothing; a closed fold must not reassure falsely.
  const checksFailed = [quality.isError, confidence.isError].filter(Boolean).length;
  const trustSummary = checksFailed === 2 ? "Checks unavailable"
    : toReview ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-200">{fmtNumber(toReview)} to review{checksFailed ? " · some checks unavailable" : ""}</span>
    : checksFailed ? "Some checks unavailable"
    : quality.isPending || confidence.isPending ? "Checking…"
    : "No warnings";

  return (
    <div className="animate-fade-in min-w-0 space-y-5">
      <PageHeader
        title="Dashboard"
        description={<>
          <span className="block font-medium text-content">
            {decisionsFailed ? `Good morning, ${plannerName} — part of your planning brief is unavailable`
              : primary ? `Good morning, ${plannerName} — ${openTotal} decision${openTotal === 1 ? "" : "s"} need you`
              : `Good morning, ${plannerName} — your planning brief is ready`}
          </span>
          <span className="block" role={decisionsFailed ? "alert" : undefined}>
            {decisionsFailed ? "Decisions could not be loaded — the queue is unknown, not empty. Use Refresh brief to retry."
              : decisions.isPending ? "Loading decisions…"
              : primary ? "Start with the forecast, then the most important action."
              : "No open order decision currently requires approval."}
          </span>
        </>}
        actions={<Button variant="secondary" icon={<RefreshCw size={14} />} onClick={refreshBrief}
          loading={decisions.isFetching || forecast.isFetching || quality.isFetching || coverage.isFetching}>Refresh brief</Button>}
      />

      <StepSection step={1} title="What we predict">
        <ForecastHero
          sourceLabel={runSourceLabel(forecast.data, { isPending: forecast.isPending, isError: forecast.isError })}
          meta={forecast.data?.completed_at ? `Next ${plural(metaWeeks, "week")} · saved ${fmtRelative(forecast.data.completed_at)}` : undefined}
          state={heroState}
          stateTitle={heroCopy.title}
          stateReason={heroCopy.reason}
          units={outlook.expected}
          weeks={weeks}
          lede={<ChangeLede change={describeChange(outlook.change, weeks, history.isError, history.isPending)} peak={peak} />}
          chart={<ForecastChart rows={forecastRows} history={historyRows} height={260} unitLabel="units / week" compact rangeDescription={RANGE_NOTE} />}
          facts={[
            { label: "Busiest week", value: peak ? `${fmtNumber(Math.round(peak.units))} units` : null, note: peak ? `w/c ${weekStartLabel(peak.date)}` : undefined },
            confidenceFact({ isPending: confidence.isPending, isError: confidence.isError, skus: confidenceSkus }),
            { label: "How it's made", value: how.value, note: how.note },
          ]}
          primaryAction={<WinButton winLabel="You're ahead of demand" className="w-full" onClick={() => navigate("/workspace/buying-sheet")}>Plan my next order</WinButton>}
          secondaryAction={<Link to="/workspace/forecasts" className="focus-ring inline-flex h-9 items-center justify-center rounded-xl text-sm font-semibold text-accent hover:underline">Open forecasts</Link>}
          status={<>
            <ForecastRunStatus forecast={forecast.data} stale={forecast.stale} refreshing={forecast.refreshing} generating={forecast.generating}
              queued={forecast.refreshStatus?.status === "pending"} waitingForOtherIndustry={forecast.waitingForOtherIndustry} error={forecast.refreshError} />
            {forecast.isError && forecastRows.length > 0 && <p role="alert" className="text-xs text-content-muted">
              Saved forecast could not be reloaded; displaying the last saved result. {getErrorMessage(forecast.error)}
            </p>}
          </>}
        />
      </StepSection>

      <StepSection step={2} title="What to do about it">
        <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <BuyPlanBrief headingLevel={3} className="h-full" />
          <TopDecision decision={primary} totals={totals} failed={decisionsFailed} pending={decisions.isPending} image={productImage} formatMoney={fmt}
            readiness={{
              // Loading and failed are never shown as missing data.
              history: history.isError ? "Unavailable" : history.isPending ? "Loading…" : hasHistory ? "Available" : "Needs data",
              forecast: forecastRows.length ? "Available" : forecast.isError || forecast.refreshError ? "Unavailable" : forecast.isPending ? "Loading…" : firstRunGoing ? "Generating…" : "Needs data",
              orders: decisionsFailed ? "Unavailable" : decisions.isPending ? "Loading…" : "None open",
            }}
            buyPlanReady={buyPlanReady} onAccept={(id) => accept.mutate(id)} accepting={accept.isPending} className="h-full" />
          <StockAtRisk count={stockoutRisk} failed={decisionsFailed} pending={decisions.isPending} className="h-full md:col-span-2 xl:col-span-1" />
        </div>
      </StepSection>

      <div className="space-y-2">
        <Disclosure title="Stock check" headingLevel={2} summary={stockSummary} persistKey="dashboard.stock">
          <div className="grid min-w-0 gap-4 xl:grid-cols-12">
            <InventorySnapshot headingLevel={3} skus={coverage.data?.skus} confidence={confidence.data?.skus} unavailable={coverage.isError} className="xl:col-span-8" />
            <BestSellers headingLevel={3} className="xl:col-span-4" />
          </div>
        </Disclosure>
        <Disclosure title="Can you trust this forecast?" headingLevel={2} summary={trustSummary} persistKey="dashboard.trust">
          <DataHealth headingLevel={3} warnings={warnings} qualityFailed={quality.isError} confidenceFailed={confidence.isError}
            lowConfidenceSkus={lowConfidenceSkus} criticalIssues={quality.data?.critical ?? 0} leadTimeAssumed={leadTimeAssumed} />
          <p className="mt-4 text-xs leading-relaxed text-content-muted">
            The shaded range on the forecast adds up each product's lower and upper estimate. That is wider than a true portfolio range,
            because it assumes every product lands at its extreme together. Recorded sales use complete Monday–Sunday weeks (UTC).
          </p>
        </Disclosure>
      </div>
    </div>
  );
};
