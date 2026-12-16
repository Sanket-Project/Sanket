import { EmptyState } from "@/components/ui/EmptyState";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Shirt, Sparkles, Radio, Boxes } from "@/components/ui/icons";
import { industryApi } from "@/api/industry";
import { forecastsApi } from "@/api/forecasts";
import { useAuthStore } from "@/stores/auth";
import { Card } from "@/components/ui/Card";
import { MetricTile } from "@/components/ui/MetricTile";
import { IndustryHero } from "@/components/dashboard/IndustryHero";
import { IndustryBoundary, IndustryForecast } from "@/components/dashboard/IndustryBoundary";
import { RankedCategories } from "@/components/dashboard/RankedCategories";
import { fmtCompact } from "@/utils/format";

const SOURCE = "From the current source report";
const MISSING = "Not in the current source report.";

export const FashionDashboard = () => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const overview = useQuery({
    queryKey: ["fashion-overview"],
    queryFn: () => industryApi.overview("fashion"),
  });
  const forecast = useQuery({
    queryKey: ["fashion-forecast"],
    queryFn: () => forecastsApi.generate({ horizon: 12 }),
    // Only fire once the auth store has confirmed the user is signed in.
    // Without this guard, the query could run before bootstrap() completes
    // and send an unauthenticated request that triggers the 401 interceptor.
    enabled: isAuthenticated,
    retry: false,
  });

  return (
    <IndustryBoundary query={overview} title="Apparel & Fashion">
      {(data) => {
        const k = data.kpis;
        return (
          <div className="space-y-2">
            <IndustryHero
              industry="fashion"
              label="Apparel & Fashion"
              title="Trend & Assortment Intelligence"
              subtitle={`${data.forecast_horizon_weeks}-week planning horizon`}
              icon={<Shirt size={26} />}
              horizonWeeks={data.forecast_horizon_weeks}
              models={data.active_models}
            />

            <Card title="Signal insight"><p className="text-sm text-content-muted">No verified signal narrative is available from this overview. Review the source before acting.</p><Link to="/workspace/trends" className="mt-3 inline-flex text-sm font-medium text-accent">Review trend evidence</Link></Card>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <MetricTile label="Active SKUs" value={k.active_skus == null ? null : fmtCompact(k.active_skus)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<Boxes size={15} />} tone="default" />
              <MetricTile label="Validated Trend Signals" value={k.validated_signals == null ? null : fmtCompact(k.validated_signals)} provenance="recorded" hint={SOURCE} unavailableReason={MISSING} icon={<Radio size={15} />} tone={k.validated_signals > 0 ? "warning" : "default"} />
              <MetricTile label="Avg Sell-Through Rate" value={null} provenance="recorded" unavailableReason="The industry overview does not report sell-through yet." icon={<Sparkles size={15} />} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
              <IndustryForecast className="lg:col-span-2" query={forecast} title="Aggregate Sell-Through Forecast" description="Median forecast with an 80% model interval" />
              <Card title="Top Trending Categories" description="Share of active SKU demand">
                <RankedCategories data={(data.top_categories ?? []).map((c) => ({ category: c.category, count: c.count }))} />
              </Card>
            </div>

            <Card title="Trend Velocity Signals"><EmptyState art="chart" variant="subtle" title="Detailed source signals unavailable" description="Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence." action={<Link to="/workspace/trends" className="btn-secondary">Open Trend Analysis</Link>} /></Card>
          </div>
        );
      }}
    </IndustryBoundary>
  );
};
