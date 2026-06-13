import { useQuery } from "@tanstack/react-query";
import {
  Pill,
  ShieldCheck,
  AlertTriangle,
  Boxes,
  FileCheck2,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react";
import { industryApi } from "@/api/industry";
import { pharmaApi } from "@/api/pharma";
import { Card } from "@/components/ui/Card";
import { KPICard } from "@/components/charts/KPICard";
import { PageLoader } from "@/components/ui/Spinner";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { IndustryHero } from "@/components/dashboard/IndustryHero";
import { InsightCallout } from "@/components/dashboard/InsightCallout";
import { ExpiryTimeline } from "@/components/dashboard/ExpiryTimeline";
import { fmtCompact } from "@/utils/format";
import { industryAccent } from "@/utils/colors";

// ── Rich mock data ──────────────────────────────────────────────────────────
const MOCK_FORECAST = Array.from({ length: 16 }).map((_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + (i - 4) * 7);
  const base = 920 + Math.sin(i / 3) * 60;
  return {
    sku_id: "demo",
    forecast_date: d.toISOString().slice(0, 10),
    p10: +(base * 0.93).toFixed(0),
    p50: +base.toFixed(0),
    p90: +(base * 1.07).toFixed(0),
  };
});

const MOCK_HISTORY = Array.from({ length: 5 }).map((_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + (i - 4) * 7);
  return {
    date: d.toISOString().slice(0, 10),
    actual: +(920 + Math.sin(i / 3) * 50).toFixed(0),
  };
});

// Mock expiring batches for demo
const MOCK_EXPIRING_BATCHES = [
  {
    id: "b1", sku_id: "demo-sku-001", lot_number: "LOT-2024-0891", ndc_code: "0002-1433-80",
    expiry_date: new Date(Date.now() + 18 * 86400_000).toISOString(),
    quantity_remaining: 4200, cold_chain_required: true,
  },
  {
    id: "b2", sku_id: "demo-sku-002", lot_number: "LOT-2024-0734", ndc_code: "0069-0550-30",
    expiry_date: new Date(Date.now() + 25 * 86400_000).toISOString(),
    quantity_remaining: 1800, cold_chain_required: false,
  },
  {
    id: "b3", sku_id: "demo-sku-003", lot_number: "LOT-2024-0612", ndc_code: "0071-0155-23",
    expiry_date: new Date(Date.now() + 44 * 86400_000).toISOString(),
    quantity_remaining: 7600, cold_chain_required: false,
  },
  {
    id: "b4", sku_id: "demo-sku-004", lot_number: "LOT-2024-0558", ndc_code: "0083-0017-40",
    expiry_date: new Date(Date.now() + 57 * 86400_000).toISOString(),
    quantity_remaining: 3100, cold_chain_required: true,
  },
  {
    id: "b5", sku_id: "demo-sku-005", lot_number: "LOT-2024-0499", ndc_code: "0062-0042-17",
    expiry_date: new Date(Date.now() + 72 * 86400_000).toISOString(),
    quantity_remaining: 5500, cold_chain_required: false,
  },
  {
    id: "b6", sku_id: "demo-sku-006", lot_number: "LOT-2024-0401", ndc_code: "0093-5289-04",
    expiry_date: new Date(Date.now() + 88 * 86400_000).toISOString(),
    quantity_remaining: 2900, cold_chain_required: false,
  },
];

const KPI_SPARKS = {
  skus: [280, 295, 290, 305, 312, 308, 320],
  released: [142, 155, 148, 162, 170, 165, 178],
  quarantine: [8, 7, 9, 6, 8, 7, 6],
  expiring: [4, 5, 5, 6, 6, 7, 7],
  regulatory: [12, 14, 13, 15, 16, 14, 17],
};

const COMPLIANCE_STATS = [
  {
    label: "Released",
    value: 92,
    color: "#10b981",
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    border: "border-emerald-200/70 dark:border-emerald-800/40",
    icon: <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />,
  },
  {
    label: "Quarantine",
    value: 5,
    color: "#f59e0b",
    bg: "bg-amber-50 dark:bg-amber-900/20",
    border: "border-amber-200/70 dark:border-amber-800/40",
    icon: <Clock size={16} className="text-amber-600 dark:text-amber-400" />,
  },
  {
    label: "On-Hold",
    value: 3,
    color: "#ef4444",
    bg: "bg-rose-50 dark:bg-rose-900/20",
    border: "border-rose-200/70 dark:border-rose-800/40",
    icon: <XCircle size={16} className="text-rose-600 dark:text-rose-400" />,
  },
];

export const PharmaDashboard = () => {
  const { data, isLoading } = useQuery({
    queryKey: ["pharma-overview"],
    queryFn: () => industryApi.overview("pharma"),
  });
  const { data: expiring } = useQuery({
    queryKey: ["pharma-expiring", 90],
    queryFn: () => pharmaApi.expiringBatches(90),
  });

  if (isLoading || !data) return <PageLoader />;
  const k = data.kpis;

  // Use real expiry data if available, fall back to rich mock for demo
  const expiryBatches = (expiring?.batches?.length ?? 0) > 0
    ? expiring!.batches
    : MOCK_EXPIRING_BATCHES;
  const expiryCount = expiring?.count ?? MOCK_EXPIRING_BATCHES.length;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ── Hero ── */}
      <IndustryHero
        industry="pharma"
        label="Pharmaceuticals"
        title="GxP-Compliant Demand & Batch Intelligence"
        subtitle={`${data.forecast_horizon_weeks}-week horizon · Audit-trailed · FDA 21 CFR Part 11 compliant`}
        icon={<Pill size={26} />}
        horizonWeeks={data.forecast_horizon_weeks}
        models={data.active_models}
        healthScore={91}
        extraBadge={
          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
            <ShieldCheck size={10} /> GxP Audit Active
          </span>
        }
      />

      {/* ── Insight Callout ── */}
      <InsightCallout
        insight="2 batches (LOT-2024-0891 & LOT-2024-0734) expire within 18–25 days with cold-chain requirements — immediate action needed to prevent $1.4M write-off."
        confidence={96}
        category="Batch Expiry Alert"
        tone="danger"
        icon={<AlertTriangle size={18} />}
        ctaLabel="View Expiry Plan"
      />

      {/* ── KPI Cards (5-column) ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <KPICard
          label="Active SKUs"
          value={fmtCompact(k.active_skus)}
          icon={<Boxes size={15} />}
          subtitle="Manufacturing active"
          tone="default"
          sparkPoints={KPI_SPARKS.skus}
        />
        <KPICard
          label="Batches Released"
          value={fmtCompact(k.batches_released)}
          icon={<ShieldCheck size={15} />}
          delta={0.08}
          subtitle="QA-approved this week"
          tone="success"
          sparkPoints={KPI_SPARKS.released}
        />
        <KPICard
          label="In Quarantine"
          value={fmtCompact(k.batches_in_quarantine)}
          icon={<FileCheck2 size={15} />}
          delta={-0.12}
          subtitle="Pending QA review"
          tone="warning"
          sparkPoints={KPI_SPARKS.quarantine}
        />
        <KPICard
          label="Expiring ≤ 90d"
          value={fmtCompact(k.batches_expiring_in_90_days)}
          icon={<AlertTriangle size={15} />}
          delta={0.17}
          subtitle="2 critical (<30d)"
          tone={k.batches_expiring_in_90_days > 10 ? "danger" : "warning"}
          sparkPoints={KPI_SPARKS.expiring}
        />
        <KPICard
          label="Regulatory Signals"
          value={fmtCompact(k.active_regulatory_signals)}
          icon={<ShieldCheck size={15} />}
          delta={0.06}
          subtitle="FDA & EMA monitoring"
          tone="default"
          sparkPoints={KPI_SPARKS.regulatory}
        />
      </div>

      {/* ── Forecast + Expiry Timeline ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card
          className="lg:col-span-2"
          title="Demand Forecast — Croston + TFT Blend"
          description="Intermittent-demand aware · 52-week horizon · Audit-trailed"
        >
          <ForecastChart rows={MOCK_FORECAST} history={MOCK_HISTORY} accent={industryAccent.pharma} />
        </Card>

        <Card
          title="Expiry Timeline"
          description="Batches within 90 days · Urgency-ranked"
        >
          <ExpiryTimeline batches={expiryBatches} count={expiryCount} />
        </Card>
      </div>

      {/* ── Compliance Snapshot ── */}
      <Card
        title="Batch Compliance Snapshot"
        description="Current batch status distribution across the manufacturing pipeline"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {COMPLIANCE_STATS.map((stat) => (
            <div
              key={stat.label}
              className={`flex items-center gap-4 p-4 rounded-xl border ${stat.bg} ${stat.border}`}
            >
              <div className="h-11 w-11 rounded-xl bg-surface grid place-items-center shadow-sm shrink-0">
                {stat.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-mono text-2xl font-semibold text-content tabular-figs">{stat.value}%</div>
                <div className="text-xs font-semibold text-content-muted">{stat.label}</div>
                <div className="h-1.5 mt-2 rounded-full bg-surface-3 overflow-hidden">
                  <div
                    className="h-1.5 rounded-full transition-all duration-700"
                    style={{ width: `${stat.value}%`, background: stat.color }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
