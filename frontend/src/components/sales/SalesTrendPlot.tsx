import { useId, useMemo } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_PROPS, ChartTooltip, GRID_PROPS } from "@/components/charts/kit";
import { describeVsAverage, percentFromAverage, seriesStats, type StatPoint } from "@/components/charts/chartInsights";

/** Above this, bar values would overlap on a phone. */
const MAX_BAR_LABELS = 12;
const LABEL = { fill: "var(--text-muted)", fontSize: 11 };

/** Sits on a surface-coloured backing so it stays readable where it crosses bars. */
function AverageLabel({ text, viewBox }: { text: string; viewBox?: { x: number; y: number; width: number } }) {
  if (!viewBox) return null;
  const width = text.length * 6 + 12;
  const x = viewBox.x + viewBox.width - width;
  return <g data-average-label="">
    <rect x={x} y={viewBox.y - 18} width={width} height={16} rx={4} fill="var(--surface)" />
    <text x={x + width / 2} y={viewBox.y - 6} textAnchor="middle" {...LABEL}>{text}</text>
  </g>;
}

interface SalesTrendPlotProps {
  chartType: "line" | "area" | "bar";
  /** Completed periods only. */
  points: StatPoint[];
  /** The period still being recorded. It never feeds the average, highest or lowest. */
  partial: { key: string; value: number } | null;
  height: number;
  seriesLabel: string;
  ariaLabel: string;
  formatValue: (value: number) => string;
  formatAxisValue: (value: number) => string;
  formatTick: (bucket: string) => string;
  formatDate: (bucket: string) => string;
}

export function SalesTrendPlot({ chartType, points, partial, height, seriesLabel, ariaLabel, formatValue, formatAxisValue, formatTick, formatDate }: SalesTrendPlotProps) {
  const gradientId = `sales-area-${useId().replace(/:/g, "")}`;
  const stats = useMemo(() => seriesStats(points), [points]);
  const data = useMemo(() => {
    const rows = points.map(point => ({
      bucket: point.key, value: point.value, partial: null as number | null,
      vsAverage: point.value === null || !stats ? null : percentFromAverage(point.value, stats.average),
    }));
    return partial ? [...rows, { bucket: partial.key, value: null, partial: partial.value, vsAverage: null }] : rows;
  }, [points, partial, stats]);
  const dot = data.length < 16 ? { r: 3.5, fill: "var(--chart-actual)", strokeWidth: 0 } : false;
  const barLabels = chartType === "bar" && data.length <= MAX_BAR_LABELS;

  return <div role="img" aria-label={ariaLabel}>
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 28, right: 16, left: 8, bottom: 10 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-area)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--chart-area)" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="bucket" {...AXIS_PROPS} tickFormatter={formatTick} minTickGap={32} />
        <YAxis {...AXIS_PROPS} width={76} tickFormatter={value => formatAxisValue(value as number)} />
        <Tooltip content={<ChartTooltip labelFormatter={formatDate} series={[
          { key: "value", label: seriesLabel, kind: "actual", format: formatValue, hideEmpty: true },
          { key: "partial", label: "So far (incomplete)", kind: "expected", format: formatValue, hideEmpty: true },
          { key: "vsAverage", label: "Compared with average", kind: "other", format: describeVsAverage, hideEmpty: true },
        ]} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
        {chartType === "bar" ? <>
          <Bar dataKey="value" stackId="sales" fill="var(--chart-actual)" maxBarSize={48} radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {barLabels && <LabelList dataKey="value" position="top" fontSize={11} fill="var(--text-muted)" formatter={(value: number | null) => value == null ? "" : formatAxisValue(value)} />}
          </Bar>
          <Bar dataKey="partial" stackId="sales" fill="var(--chart-actual)" fillOpacity={0.35} maxBarSize={48} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </> : <>
          {chartType === "line"
            ? <Line type="linear" dataKey="value" stroke="var(--chart-actual)" strokeWidth={2.5} dot={dot} connectNulls={false} isAnimationActive={false} />
            : <Area type="linear" dataKey="value" stroke="var(--chart-actual)" strokeWidth={2.5} fill={`url(#${gradientId})`} dot={dot} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />}
          <Line dataKey="partial" stroke="none" dot={{ r: 4.5, fill: "var(--surface)", stroke: "var(--chart-actual)", strokeWidth: 2 }} legendType="none" isAnimationActive={false} />
        </>}
        {stats && <ReferenceLine y={stats.average} stroke="var(--border-strong)" strokeDasharray="4 4"
          label={<AverageLabel text={`Average ${formatValue(stats.average)}`} />} />}
        {stats?.highest && !barLabels && <ReferenceDot x={stats.highest.key} y={stats.highest.value} r={4} fill="var(--chart-actual)" stroke="var(--surface)"
          label={{ ...LABEL, value: `Highest ${formatValue(stats.highest.value)}`, position: "top" }} />}
        {stats?.lowest && !barLabels && <ReferenceDot x={stats.lowest.key} y={stats.lowest.value} r={4} fill="var(--chart-actual)" stroke="var(--surface)"
          label={{ ...LABEL, value: `Lowest ${formatValue(stats.lowest.value)}`, position: "top" }} />}
        {partial && <ReferenceDot x={partial.key} y={partial.value} r={0} fill="none" stroke="none" label={{ ...LABEL, value: "So far", position: "top" }} />}
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}
