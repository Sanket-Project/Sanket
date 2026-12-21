import { EmptyState } from "@/components/ui/EmptyState";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Cpu, AlertTriangle, Boxes, Tag, Clock } from "@/components/ui/icons";
import { industryApi } from "@/api/industry";
import { forecastsApi } from "@/api/forecasts";
import { Card } from "@/components/ui/Card";
import { MetricTile } from "@/components/ui/MetricTile";
import { IndustryHero } from "@/components/dashboard/IndustryHero";
import { IndustryBoundary, IndustryForecast } from "@/components/dashboard/IndustryBoundary";
import { RankedCategories } from "@/components/dashboard/RankedCategories";
import { fmtCompact } from "@/utils/format";

const SOURCE = "From the current source report";
const MISSING = "Not in the current source report.";

export const ElectronicsDashboard = () => {
  const overview = useQuery({
    queryKey: ["electronics-overview"],
    queryFn: () => industryApi.overview("electronics"),
  });
  const forecast = useQuery({
    queryKey: ["electronics-forecast"],
    queryFn: () => forecastsApi.generate({ horizon: 12 }),
  });

  return (
    <IndustryBoundary query={overview} title="Consumer Electronics">
      {(data) => {
        const k = data.kpis;
        return (
          <div className="space-y-2">
            <IndustryHero
              industry="electronics"
              label="Consumer Electronics"
              title="Component Risk & Demand Sensing"
              subtitle={`${data.forecast_horizon_weeks}-week planning horizon`}
              icon={<Cpu size={26} />}
              horizonWeeks={data.forecast_horizon_weeks}
              models={data.active_models}
            />

            <Card title="Signal insight"><p className="text-sm text-content-muted">No verified signal narrative is available from this overview. Review the source before acting.</p><Link to="/workspace/trends" className="mt-3 inline-flex text-sm font-medium text-accent">Review trend evidence</Link></Card>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <MetricTile label="Active SKUs" value={k.active_skus == null ? null : fmtCompact(k.active_skus)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<Boxes size={15} />} tone="default" />
              <MetricTile label="Logistics Disruptions" value={k.logistics_disruption_signals == null ? null : fmtCompact(k.logistics_disruption_signals)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<AlertTriangle size={15} />} tone={k.logistics_disruption_signals > 5 ? "danger" : k.logistics_disruption_signals > 0 ? "warning" : "default"} />
              <MetricTile label="Competitor Price Moves" value={k.competitor_price_signals == null ? null : fmtCompact(k.competitor_price_signals)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<Tag size={15} />} tone={k.competitor_price_signals > 0 ? "warning" : "default"} />
              <MetricTile label="Avg Lead Time" value={null} provenance="recorded" unavailableReason="The industry overview does not report lead time yet." icon={<Clock size={15} />} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
              <IndustryForecast className="lg:col-span-2" query={forecast} title="Demand Forecast" description="P10/P50/P90 · Weekly resolution" />
              <Card title="Top Product Categories" description="Active SKU distribution">
                <RankedCategories data={(data.top_categories ?? []).map((c) => ({ category: c.category, count: c.count }))} />
              </Card>
            </div>

            <Card title="Component Risk Radar"><EmptyState art="chart" variant="subtle" title="Detailed source signals unavailable" description="Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence." action={<Link to="/workspace/trends" className="btn-secondary">Open Trend Analysis</Link>} /></Card>
          </div>
        );
      }}
    </IndustryBoundary>
  );
};
