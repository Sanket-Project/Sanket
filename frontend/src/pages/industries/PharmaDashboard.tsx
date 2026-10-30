import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Pill, ShieldCheck, AlertTriangle, Boxes, FileCheck2, CheckCircle2, Clock, XCircle } from "@/components/ui/icons";
import { industryApi } from "@/api/industry";
import { forecastsApi } from "@/api/forecasts";
import { pharmaApi } from "@/api/pharma";
import { Card } from "@/components/ui/Card";
import { MetricTile } from "@/components/ui/MetricTile";
import { ErrorState, UnavailableState } from "@/components/ui/StateViews";
import { IndustryHero } from "@/components/dashboard/IndustryHero";
import { IndustryBoundary, IndustryForecast } from "@/components/dashboard/IndustryBoundary";
import { InsightCallout } from "@/components/dashboard/InsightCallout";
import { ExpiryTimeline } from "@/components/dashboard/ExpiryTimeline";
import { fmtCompact } from "@/utils/format";
import type { PharmaBatchExpiring } from "@/types/api";

const SOURCE_MISSING = "Not in the current source report.";

function daysUntil(isoDate: string): number {
  const ms = new Date(isoDate).getTime() - Date.now();
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** Build the expiry insight from real batch data instead of hardcoded copy. */
function buildExpiryInsight(batches: PharmaBatchExpiring[]): {
  message: string;
  tone: "danger" | "warning" | "success";
} {
  if (batches.length === 0) {
    return {
      message: "No released batches are expiring within the next 90 days — shelf-life risk is currently low.",
      tone: "success",
    };
  }
  const urgent = batches.slice(0, 2);
  const lotList = urgent.map((b) => b.lot_number).join(" & ");
  const days = urgent.map((b) => daysUntil(b.expiry_date));
  const dayRange =
    Math.min(...days) === Math.max(...days)
      ? `${Math.min(...days)} days`
      : `${Math.min(...days)}–${Math.max(...days)} days`;
  const anyColdChain = urgent.some((b) => b.cold_chain_required);
  const critical = batches.filter((b) => daysUntil(b.expiry_date) <= 30).length;
  const suffix = critical > 0 ? ` ${critical} lot${critical !== 1 ? "s" : ""} need${critical === 1 ? "s" : ""} immediate action.` : "";
  return {
    message: `${batches.length} batch${batches.length !== 1 ? "es" : ""} (${lotList}${batches.length > 2 ? ", +" + (batches.length - 2) + " more" : ""}) expire within ${dayRange}${anyColdChain ? " with cold-chain requirements" : ""}.${suffix}`,
    tone: critical > 0 ? "danger" : "warning",
  };
}

const COMPLIANCE = [
  {
    label: "Released",
    key: "batches_released",
    bar: "bg-emerald-500",
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    border: "border-emerald-200/70 dark:border-emerald-800/40",
    icon: <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />,
  },
  {
    label: "Quarantine",
    key: "batches_in_quarantine",
    bar: "bg-amber-500",
    bg: "bg-amber-50 dark:bg-amber-900/20",
    border: "border-amber-200/70 dark:border-amber-800/40",
    icon: <Clock size={16} className="text-amber-600 dark:text-amber-400" />,
  },
  {
    label: "Rejected / Recalled / Expired",
    key: "batches_non_conforming",
    bar: "bg-rose-500",
    bg: "bg-rose-50 dark:bg-rose-900/20",
    border: "border-rose-200/70 dark:border-rose-800/40",
    icon: <XCircle size={16} className="text-rose-600 dark:text-rose-400" />,
  },
];

export const PharmaDashboard = () => {
  const navigate = useNavigate();
  const overview = useQuery({
    queryKey: ["pharma-overview"],
    queryFn: () => industryApi.overview("pharma"),
  });
  const expiry = useQuery({
    queryKey: ["pharma-expiring", 90],
    queryFn: () => pharmaApi.expiringBatches(90),
  });
  const forecast = useQuery({
    queryKey: ["pharma-forecast"],
    queryFn: () => forecastsApi.generate({ horizon: 16 }),
  });

  return (
    <IndustryBoundary query={overview} title="Pharmaceuticals">
      {(data) => {
        const k = data.kpis;
        const expiryBatches = expiry.data?.batches ?? [];
        const insight = buildExpiryInsight(expiryBatches);
        const critical = k.batches_expiring_critical_30_days;
        const expiring = k.batches_expiring_in_90_days;
        const totalBatches = k.batches_total;
        return (
          <div className="space-y-4">
            <IndustryHero
              industry="pharma"
              label="Pharmaceuticals"
              title="GxP-Compliant Demand & Batch Intelligence"
              subtitle={`${data.forecast_horizon_weeks}-week horizon · Audit-trailed · FDA 21 CFR Part 11 compliant`}
              icon={<Pill size={26} />}
              horizonWeeks={data.forecast_horizon_weeks}
              models={data.active_models}
              extraBadge={
                <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                  <ShieldCheck size={10} /> GxP Audit Active
                </span>
              }
            />

            <InsightCallout
              insight={expiry.isError ? "Batch expiry source unavailable. Open the batch page to retry." : expiry.isLoading ? "Checking batch expiry dates…" : insight.message}
              category="Batch Expiry"
              tone={expiry.isError || expiry.isLoading ? "info" : insight.tone}
              icon={<AlertTriangle size={18} />}
              ctaLabel="View Expiry Plan"
              onCta={() => navigate("/workspace/pharma/batches")}
            />

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <MetricTile label="Active SKUs" value={k.active_skus == null ? null : fmtCompact(k.active_skus)} provenance="recorded" hint="Manufacturing active" unavailableReason={SOURCE_MISSING} icon={<Boxes size={15} />} />
              <MetricTile label="Batches Released" value={k.batches_released == null ? null : fmtCompact(k.batches_released)} provenance="recorded" hint="QA-approved" unavailableReason={SOURCE_MISSING} icon={<ShieldCheck size={15} />} tone="success" />
              <MetricTile label="In Quarantine" value={k.batches_in_quarantine == null ? null : fmtCompact(k.batches_in_quarantine)} provenance="recorded" hint="Pending QA review" unavailableReason={SOURCE_MISSING} icon={<FileCheck2 size={15} />} tone={k.batches_in_quarantine > 0 ? "warning" : "default"} />
              <MetricTile label="Expiring ≤ 90d" value={expiring == null ? null : fmtCompact(expiring)} provenance="recorded" hint={critical == null ? "Critical count not reported" : `${critical} critical (<30d)`} unavailableReason={SOURCE_MISSING} icon={<AlertTriangle size={15} />} tone={expiring > 10 ? "danger" : critical > 0 ? "warning" : "default"} />
              <MetricTile label="Regulatory Signals" value={k.active_regulatory_signals == null ? null : fmtCompact(k.active_regulatory_signals)} provenance="recorded" hint="FDA & EMA monitoring" unavailableReason={SOURCE_MISSING} icon={<ShieldCheck size={15} />} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <IndustryForecast className="lg:col-span-2" query={forecast} title="Demand forecast" description="Demand estimate with a labeled model interval" />
              <Card title="Expiry Timeline" description="Batches within 90 days · Urgency-ranked">
                {expiry.isError
                  ? <ErrorState title="Batch expiry unavailable" onRetry={() => void expiry.refetch()} retryLabel="Retry batches" />
                  : <ExpiryTimeline batches={expiryBatches} count={expiry.data?.count ?? 0} />}
              </Card>
            </div>

            <Card title="Batch Compliance Snapshot" description="Current batch status distribution across the manufacturing pipeline">
              {totalBatches == null ? (
                <UnavailableState title="Batch counts not reported" reason="The industry overview did not include batch totals, so no percentages are shown." />
              ) : totalBatches === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-sm font-semibold text-content-muted">No batch data yet</p>
                  <p className="text-xs text-content-subtle mt-1">
                    Import batch records (lot numbers, GxP status, expiry dates) to populate this snapshot.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {COMPLIANCE.map((stat) => {
                    const count = k[stat.key];
                    const pct = count == null ? null : Math.round((count / totalBatches) * 100);
                    return (
                      <div key={stat.label} className={`flex items-center gap-4 p-4 rounded-xl border ${stat.bg} ${stat.border}`}>
                        <div className="h-11 w-11 rounded-xl bg-surface grid place-items-center shadow-sm shrink-0">{stat.icon}</div>
                        <div className="flex-1 min-w-0">
                          <div className="t-kpi">{pct == null ? "Not reported" : `${pct}%`}</div>
                          <div className="text-xs font-semibold text-content-muted">{stat.label}</div>
                          <div className="h-1.5 mt-2 rounded-full bg-surface-3 overflow-hidden">
                            {pct != null && <div className={`h-1.5 rounded-full transition-[width] duration-base ease-standard ${stat.bar}`} style={{ width: `${pct}%` }} />}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        );
      }}
    </IndustryBoundary>
  );
};
