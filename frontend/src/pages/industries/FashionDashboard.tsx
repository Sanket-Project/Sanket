import { useQuery } from "@tanstack/react-query";
import {
  Shirt,
  Sparkles,
  Radio,
  Boxes,
  Flame,
  Heart,
  Star,
  TrendingUp,
} from "lucide-react";
import { industryApi } from "@/api/industry";
import { Card } from "@/components/ui/Card";
import { KPICard } from "@/components/charts/KPICard";
import { PageLoader } from "@/components/ui/Spinner";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { IndustryHero } from "@/components/dashboard/IndustryHero";
import { InsightCallout } from "@/components/dashboard/InsightCallout";
import { RankedCategories } from "@/components/dashboard/RankedCategories";
import { fmtCompact } from "@/utils/format";

// ── Rich mock data ──────────────────────────────────────────────────────────
const MOCK_FORECAST = Array.from({ length: 12 }).map((_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + (i - 4) * 7);
  const base = 4000 + Math.sin(i / 2) * 800;
  return {
    sku_id: "demo",
    forecast_date: d.toISOString().slice(0, 10),
    p10: +(base * 0.78).toFixed(0),
    p50: +base.toFixed(0),
    p90: +(base * 1.24).toFixed(0),
  };
});

const MOCK_HISTORY = Array.from({ length: 5 }).map((_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + (i - 4) * 7);
  return {
    date: d.toISOString().slice(0, 10),
    actual: +(4000 + Math.sin(i / 2) * 700).toFixed(0),
  };
});

const MOCK_CATEGORIES = [
  { category: "Women's Apparel", count: 1240, trend: "up" as const },
  { category: "Men's Casualwear", count: 980, trend: "up" as const },
  { category: "Footwear", count: 760, trend: "flat" as const },
  { category: "Sportswear", count: 580, trend: "up" as const },
  { category: "Accessories", count: 420, trend: "down" as const },
  { category: "Kids & Teens", count: 310, trend: "flat" as const },
];

const TREND_SIGNALS = [
  {
    signal: "Quiet Luxury Aesthetic",
    source: "Instagram + TikTok",
    sentiment: 94,
    velocity: "+31%",
    icon: <Star size={13} />,
  },
  {
    signal: "Y2K Revival — Denim",
    source: "Pinterest + Runway",
    sentiment: 88,
    velocity: "+27%",
    icon: <Flame size={13} />,
  },
  {
    signal: "Sustainable Fabrics",
    source: "Google Search + Press",
    sentiment: 76,
    velocity: "+19%",
    icon: <Heart size={13} />,
  },
];

const KPI_SPARKS = {
  skus: [2100, 2140, 2155, 2178, 2190, 2215, 2242],
  signals: [38, 42, 47, 53, 58, 64, 71],
  sellThrough: [62, 65, 67, 70, 68, 72, 74],
};

export const FashionDashboard = () => {
  const { data, isLoading } = useQuery({
    queryKey: ["fashion-overview"],
    queryFn: () => industryApi.overview("fashion"),
  });

  if (isLoading || !data) return <PageLoader />;
  const k = data.kpis;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ── Hero ── */}
      <IndustryHero
        industry="fashion"
        label="Apparel & Fashion"
        title="Trend & Assortment Intelligence"
        subtitle={`${data.forecast_horizon_weeks}-week horizon · ${data.active_models.length} AI models · Social signal tracking`}
        icon={<Shirt size={26} />}
        horizonWeeks={data.forecast_horizon_weeks}
        models={data.active_models}
        healthScore={84}
        extraBadge={
          <span className="flex items-center gap-1 text-pink-600 dark:text-pink-400 font-semibold">
            <TrendingUp size={10} /> SS26 season active
          </span>
        }
      />

      {/* ── Insight Callout ── */}
      <InsightCallout
        insight="'Quiet Luxury' trend surging across Instagram & TikTok — 31% demand velocity increase for neutral-toned Women's Apparel predicted in next 3 weeks."
        confidence={91}
        category="Trend Signal"
        tone="success"
        icon={<Sparkles size={18} />}
        ctaLabel="View Trend Details"
      />

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KPICard
          label="Active SKUs"
          value={fmtCompact(k.active_skus)}
          icon={<Boxes size={15} />}
          delta={0.084}
          subtitle="vs. prior season"
          tone="default"
          sparkPoints={KPI_SPARKS.skus}
        />
        <KPICard
          label="Validated Trend Signals"
          value={fmtCompact(k.validated_signals)}
          icon={<Radio size={15} />}
          delta={0.318}
          subtitle="3 new this week"
          tone="success"
          sparkPoints={KPI_SPARKS.signals}
        />
        <KPICard
          label="Avg Sell-Through Rate"
          value="74%"
          icon={<Sparkles size={15} />}
          delta={0.06}
          subtitle="+6% vs. SS25 season"
          tone="success"
          sparkPoints={KPI_SPARKS.sellThrough}
        />
      </div>

      {/* ── Charts + Categories ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card
          className="lg:col-span-2"
          title="Aggregate Sell-Through Forecast"
          description="Median forecast with 80% prediction interval · Trend-adjusted"
        >
          <ForecastChart rows={MOCK_FORECAST} history={MOCK_HISTORY} accent="#E91E63" />
        </Card>

        <Card title="Top Trending Categories" description="Share of active SKU demand">
          <RankedCategories data={MOCK_CATEGORIES} accent="#E91E63" />
        </Card>
      </div>

      {/* ── Trend Velocity Panel ── */}
      <Card
        title="Trend Velocity Signals"
        description="Real-time social & market trend signals · Sentiment score · Week-over-week velocity"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {TREND_SIGNALS.map((tr) => (
            <div
              key={tr.signal}
              className="flex flex-col gap-3 p-4 rounded-xl border border-pink-200/70 bg-pink-50/50 dark:border-pink-800/40 dark:bg-pink-900/10"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="h-8 w-8 rounded-lg bg-pink-100 dark:bg-pink-900/40 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
                  {tr.icon}
                </div>
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-1.5 py-0.5 rounded-md">
                  {tr.velocity}
                </span>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                  {tr.signal}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{tr.source}</p>
              </div>
              {/* Sentiment bar */}
              <div>
                <div className="flex items-center justify-between text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  <span>Sentiment</span>
                  <span>{tr.sentiment}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-pink-100 dark:bg-pink-900/50 overflow-hidden">
                  <div
                    className="h-1.5 rounded-full transition-all duration-700"
                    style={{ width: `${tr.sentiment}%`, background: "#E91E63" }}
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
