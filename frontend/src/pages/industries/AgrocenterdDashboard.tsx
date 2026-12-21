import { EmptyState } from "@/components/ui/EmptyState";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Sprout, CloudRain, ShieldCheck, Boxes } from "@/components/ui/icons";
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

export const AgrocenterdDashboard = () => {
  const overview = useQuery({
    queryKey: ["agrocenter-overview"],
    queryFn: () => industryApi.overview("agrocenter"),
  });
  const forecast = useQuery({
    queryKey: ["agrocenter-forecast"],
    queryFn: () => forecastsApi.generate({ horizon: 26 }),
  });

  return (
    <IndustryBoundary query={overview} title="Agrocenter & Farm Inputs">
      {(data) => {
        const k = data.kpis;
        return (
          <div className="space-y-2">
            <IndustryHero
              industry="agrocenter"
              label="Agrocenter & Farm Inputs"
              title="Seasonal Input Demand Intelligence"
              subtitle={`${data.forecast_horizon_weeks}-week planning horizon`}
              icon={<Sprout size={26} />}
              horizonWeeks={data.forecast_horizon_weeks}
              models={data.active_models}
            />

            <Card title="Signal insight"><p className="text-sm text-content-muted">No verified signal narrative is available from this overview. Review the source before acting.</p><Link to="/workspace/trends" className="mt-3 inline-flex text-sm font-medium text-accent">Review trend evidence</Link></Card>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <MetricTile label="Active SKUs" value={k.active_skus == null ? null : fmtCompact(k.active_skus)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<Boxes size={15} />} tone="default" />
              <MetricTile label="Weather Signals" value={k.active_weather_signals == null ? null : fmtCompact(k.active_weather_signals)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<CloudRain size={15} />} tone={k.active_weather_signals > 0 ? "warning" : "default"} />
              <MetricTile label="Regulatory Alerts" value={k.validated_regulatory_signals == null ? null : fmtCompact(k.validated_regulatory_signals)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<ShieldCheck size={15} />} tone={k.validated_regulatory_signals > 0 ? "warning" : "default"} />
              <MetricTile label="Planting Season" value={null} provenance="recorded" unavailableReason="The industry overview does not report the planting season yet." icon={<Sprout size={15} />} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
              <IndustryForecast className="lg:col-span-2" query={forecast} title="Seasonal Demand Forecast" description="Expected demand with an 80% model interval" />
              <Card title="Top Input Categories" description="Share of active product count">
                <RankedCategories data={(data.top_categories ?? []).map((c) => ({ category: c.category, count: c.count }))} />
              </Card>
            </div>

            <Card title="Active Weather Impact Signals"><EmptyState art="chart" variant="subtle" title="Detailed source signals unavailable" description="Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence." action={<Link to="/workspace/trends" className="btn-secondary">Open Trend Analysis</Link>} /></Card>
          </div>
        );
      }}
    </IndustryBoundary>
  );
};
