import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { useMemo } from "react";
import { format, parseISO } from "date-fns";
import type { HybridForecastSeries } from "@/types/api";
import { AXIS_PROPS, ChartTooltip, GRID_PROPS, formatCompact, type TooltipSeries } from "@/components/charts/kit";

export const SCENARIO_TOOLTIP_SERIES: TooltipSeries[] = [
  { key: "p50", label: "Scenario demand", kind: "expected" },
  { key: "baseline", label: "Baseline", kind: "other" },
  { key: "band", label: "Scenario range (P10–P90)", kind: "range" },
];

interface Props { series: HybridForecastSeries; accent?: string; height?: number; showBaseline?: boolean }

export const ScenarioBands = ({ series, accent = "var(--chart-forecast)", height = 340, showBaseline = true }: Props) => {
  const data = useMemo(() => series.ds.map((d, i) => ({ date: d, p50: series.p50[i], baseline: series.baseline_p50[i] ?? null, band: [series.p10[i], series.p90[i]] })), [series]);
  const tooltipSeries = showBaseline ? SCENARIO_TOOLTIP_SERIES : SCENARIO_TOOLTIP_SERIES.filter((s) => s.key !== "baseline");
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="date" {...AXIS_PROPS} tickFormatter={(d) => format(parseISO(d), "MMM d")} minTickGap={28} />
        <YAxis {...AXIS_PROPS} width={44} tickFormatter={(v) => formatCompact(v)} />
        <Tooltip content={<ChartTooltip series={tooltipSeries} labelFormatter={(d) => format(parseISO(d), "MMM d, yyyy")} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
        <Area type="linear" dataKey="band" stroke="none" fill={accent} fillOpacity={0.12} isAnimationActive={false} />
        {showBaseline && <Line type="linear" dataKey="baseline" stroke="var(--text-subtle)" strokeWidth={1.5} strokeDasharray="2 3" dot={false} isAnimationActive={false} />}
        <Line type="linear" dataKey="p50" stroke={accent} strokeWidth={2} strokeDasharray="6 5" strokeLinecap="round" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
};
