import { useQuery } from "@tanstack/react-query";
import {
  Cpu,
  AlertTriangle,
  Boxes,
  Tag,
  Clock,
  Package,
  ShipIcon,
} from "lucide-react";
import { industryApi } from "@/api/industry";
import { Card } from "@/components/ui/Card";
import { KPICard } from "@/components/charts/KPICard";
import { PageLoader } from "@/components/ui/Spinner";
import { Badge } from "@/components/ui/Badge";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { IndustryHero } from "@/components/dashboard/IndustryHero";
import { InsightCallout } from "@/components/dashboard/InsightCallout";
import { RankedCategories } from "@/components/dashboard/RankedCategories";
import { fmtCompact } from "@/utils/format";

// ── Rich mock data ──────────────────────────────────────────────────────────
const MOCK_FORECAST = Array.from({ length: 12 }).map((_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + (i - 4) * 7);
  const base = 1800 + Math.cos(i / 2) * 240;
  return {
    sku_id: "demo",
    forecast_date: d.toISOString().slice(0, 10),
    p10: +(base * 0.85).toFixed(0),
    p50: +base.toFixed(0),
    p90: +(base * 1.18).toFixed(0),
  };
});

const MOCK_HISTORY = Array.from({ length: 5 }).map((_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + (i - 4) * 7);
  return {
    date: d.toISOString().slice(0, 10),
    actual: +(1800 + Math.cos(i / 2) * 220).toFixed(0),
  };
});

const MOCK_CATEGORIES = [
  { category: "Smartphones", count: 980, trend: "up" as const },
  { category: "Laptops & Tablets", count: 740, trend: "up" as const },
  { category: "Audio & Wearables", count: 520, trend: "flat" as const },
  { category: "Smart Home", count: 380, trend: "up" as const },
  { category: "Gaming", count: 290, trend: "down" as const },
  { category: "Accessories", count: 210, trend: "flat" as const },
];

const RISK_SIGNALS = [
  {
    component: "TSMC 5nm Chips",
    risk: "High",
    leadTime: "18 weeks",
    tone: "danger" as const,
  },
  {
    component: "Samsung OLED Panels",
    risk: "Medium",
    leadTime: "10 weeks",
    tone: "warning" as const,
  },
  {
    component: "Lithium Battery Cells",
    risk: "Medium",
    leadTime: "8 weeks",
    tone: "warning" as const,
  },
  {
    component: "Bosch MEMS Sensors",
    risk: "Low",
    leadTime: "4 weeks",
    tone: "success" as const,
  },
];

const KPI_SPARKS = {
  skus: [1120, 1145, 1138, 1160, 1175, 1182, 1198],
  disruptions: [4, 5, 7, 9, 8, 11, 12],
  price: [18, 21, 19, 24, 22, 26, 28],
  leadTime: [12, 13, 14, 16, 15, 17, 18],
};

const RISK_BADGE: Record<string, "danger" | "warning" | "success"> = {
  High: "danger",
  Medium: "warning",
  Low: "success",
};

export const ElectronicsDashboard = () => {
  const { data, isLoading } = useQuery({
    queryKey: ["electronics-overview"],
    queryFn: () => industryApi.overview("electronics"),
  });
  if (isLoading || !data) return <PageLoader />;
  const k = data.kpis;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ── Hero ── */}
      <IndustryHero
        industry="electronics"
        label="Consumer Electronics"
        title="Component Risk & Demand Sensing"
        subtitle={`${data.forecast_horizon_weeks}-week horizon · Lead-time aware · Real-time supplier signals`}
        icon={<Cpu size={26} />}
        horizonWeeks={data.forecast_horizon_weeks}
        models={data.active_models}
        healthScore={68}
        extraBadge={
          <span className="flex items-center gap-1 text-rose-500 font-semibold">
            <AlertTriangle size={10} /> 3 supply risks
          </span>
        }
      />

      {/* ── Insight Callout ── */}
      <InsightCallout
        insight="TSMC 5nm chip shortage may constrain Smartphone production by 23% in Q3 — consider forward purchasing within 2 weeks."
        confidence={82}
        category="Supply Chain Risk"
        tone="danger"
        icon={<ShipIcon size={18} />}
        ctaLabel="View Risk Details"
      />

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          label="Active SKUs"
          value={fmtCompact(k.active_skus)}
          icon={<Boxes size={15} />}
          delta={0.042}
          subtitle="vs. prior month"
          tone="default"
          sparkPoints={KPI_SPARKS.skus}
        />
        <KPICard
          label="Logistics Disruptions"
          value={fmtCompact(k.logistics_disruption_signals)}
          icon={<AlertTriangle size={15} />}
          delta={0.18}
          subtitle="3 high-severity active"
          tone={k.logistics_disruption_signals > 5 ? "danger" : "warning"}
          sparkPoints={KPI_SPARKS.disruptions}
        />
        <KPICard
          label="Competitor Price Moves"
          value={fmtCompact(k.competitor_price_signals)}
          icon={<Tag size={15} />}
          delta={0.12}
          subtitle="Last 7 days"
          tone="warning"
          sparkPoints={KPI_SPARKS.price}
        />
        <KPICard
          label="Avg Lead Time"
          value="18 wks"
          icon={<Clock size={15} />}
          delta={0.09}
          subtitle="+2wk vs. Q1 avg"
          tone="danger"
          sparkPoints={KPI_SPARKS.leadTime}
        />
      </div>

      {/* ── Charts + Risk Panel ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card
          className="lg:col-span-2"
          title="Demand Forecast"
          description="P10/P50/P90 · Component-risk adjusted · Weekly resolution"
        >
          <ForecastChart rows={MOCK_FORECAST} history={MOCK_HISTORY} accent="#00BCD4" />
        </Card>

        <Card title="Top Product Categories" description="Active SKU distribution">
          <RankedCategories data={MOCK_CATEGORIES} accent="#00BCD4" />
        </Card>
      </div>

      {/* ── Component Risk Panel ── */}
      <Card
        title="Component Risk Radar"
        description="Critical supply components · Risk level · Estimated lead time"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {RISK_SIGNALS.map((r) => (
            <div
              key={r.component}
              className="flex flex-col gap-2 p-3.5 rounded-xl border bg-slate-50/60 dark:bg-slate-800/30 dark:border-slate-700/40 border-slate-200/60"
            >
              <div className="flex items-center justify-between">
                <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-700/50 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                  <Package size={14} />
                </div>
                <Badge variant={RISK_BADGE[r.risk]}>{r.risk} Risk</Badge>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 leading-snug">
                  {r.component}
                </p>
                <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                  <Clock size={10} />
                  <span>Lead time: {r.leadTime}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
