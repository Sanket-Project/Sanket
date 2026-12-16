import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ErrorBar,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { memo, useMemo } from "react";
import { format, parseISO } from "date-fns";
import type { ForecastRow } from "@/types/api";
import { fmtNumber } from "@/utils/format";
import { FORECAST_TOOLTIP_SERIES, chartSummary, forecastInsights, prepareHistory, type HistoryPoint } from "@/components/charts/forecastChartData";
import { AXIS_PROPS, ChartStats, ChartTooltip, GRID_PROPS } from "@/components/charts/kit";

import { ChartTypeSelect } from "./ChartTypeSelect";
import { useChartType, TREND_TYPES } from "./useChartType";

interface Props {
  rows: ForecastRow[];
  /** Must use the same buckets as `rows` (weekly forecasts ⇒ weekly actuals). */
  history?: HistoryPoint[];
  accent?: string;
  height?: number;
  compact?: boolean;
  /** Unit of every plotted value, e.g. "units / week". */
  unitLabel?: string;
  /** Aggregate charts must explain their bounds without claiming calibrated coverage. */
  rangeDescription?: string;
}

type ChartPoint = {
  date: string;
  actual: number | null;
  p50: number | null;
  band: [number, number] | null;
  rangeError: [number, number] | null;
};

export const ForecastChart = memo(function ForecastChart({
  rows,
  history,
  accent = "var(--chart-forecast)",
  height = 260,
  compact = false,
  unitLabel = "units / week",
  rangeDescription = "The range joins the model’s lower and upper estimates. It is not a promise that sales will fall inside it. The P10–P90 band is nominally an 80% model interval; its coverage has not been validated for this forecast.",
}: Props) {
  const [chartType, setChartType] = useChartType("forecast-demand", TREND_TYPES, "line");
  const validHistory = useMemo(() => prepareHistory(history), [history]);
  const data = useMemo<ChartPoint[]>(() => {
    const fcMap = new Map(rows.map((row) => [row.forecast_date, row]));
    const historyMap = new Map(validHistory.map((point) => [point.date.slice(0, 10), point.actual]));
    const dates = new Set([...fcMap.keys(), ...historyMap.keys()]);
    return Array.from(dates).sort().map((date) => {
      const forecast = fcMap.get(date);
      return {
        date,
        actual: historyMap.get(date) ?? null,
        p50: forecast?.p50 ?? null,
        band: forecast ? [forecast.p10, forecast.p90] : null,
        rangeError: forecast ? [forecast.p50 - forecast.p10, forecast.p90 - forecast.p50] : null,
      };
    });
  }, [rows, validHistory]);

  const forecastDates = rows.map(row => row.forecast_date).sort();
  const forecastStart = forecastDates[0];
  const dateText = (date: string) => format(parseISO(date), "d MMM yyyy");
  const hasActuals = validHistory.some((point) => point.actual !== null);
  const summary = useMemo(() => chartSummary(rows, validHistory), [rows, validHistory]);
  const insights = useMemo(() => forecastInsights(rows, validHistory), [rows, validHistory]);
  const isBar = chartType === "bar";
  const units = (value: number) => `${fmtNumber(value)} units`;

  if (!data.length) {
    return <div className="grid h-56 place-items-center text-sm text-content-subtle">No forecast data yet.</div>;
  }

  return (
    <figure aria-label="Actual and expected demand chart" className="m-0">
      {insights && <p className={`${compact ? "mb-1.5" : "mb-3"} text-base font-semibold leading-relaxed text-content`}>{insights.headline}</p>}
      {insights && !compact && <div className="mb-4"><ChartStats items={[
        ...(insights.recentAverage === null ? [] : [{ label: "Recent weekly average", value: units(insights.recentAverage), note: "Last four weeks with records" }]),
        { label: "Expected that week", value: units(insights.first.p50), note: `Week of ${dateText(insights.first.forecast_date)}` },
        { label: "Expected total", value: units(insights.expectedTotal), note: `Across ${rows.length} ${rows.length === 1 ? "week" : "weeks"}` },
        { label: "Likely range that week", value: `${fmtNumber(insights.first.p10)}–${fmtNumber(insights.first.p90)} units`, note: "Model estimate, not a guarantee" },
      ]} /></div>}
      <div className={`${compact ? "mb-2" : "mb-4"} flex flex-wrap items-start justify-between gap-3`}>
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-content">{unitLabel}</p>
          {forecastStart && <p className="text-xs text-content-muted">Estimates start {dateText(forecastStart)} · through {dateText(forecastDates[forecastDates.length - 1])}</p>}
        </div>
        <div className="flex items-center gap-2"><span className="text-xs text-content-muted">View</span><ChartTypeSelect label="Forecast chart type" value={chartType} onChange={setChartType} types={TREND_TYPES} /></div>
      </div>
      <div className={`${compact ? "mb-2" : "mb-4"} flex flex-wrap items-center gap-x-5 gap-y-2 text-sm`}>
        {hasActuals && <span className="inline-flex items-center gap-2 text-content"><span aria-hidden="true" className="h-0.5 w-6 bg-[var(--chart-actual)]" />Past sales</span>}
        {rows.length > 0 && <span className="inline-flex items-center gap-2 text-content"><span aria-hidden="true" className="w-6 border-t-2 border-dashed" style={{ borderColor: accent }} />Future estimates</span>}
        {rows.length > 0 && <span className="inline-flex items-center gap-2 text-content-muted">{isBar ? <span aria-hidden="true" className="mx-3 h-3 w-px bg-[var(--text-subtle)]" /> : <span aria-hidden="true" className="h-3 w-6 rounded-sm" style={{ background: accent, opacity: 0.2 }} />}Model estimate range</span>}
      </div>
      <figcaption className={`${compact ? "mb-1.5" : "mb-3"} text-xs leading-relaxed text-content-muted`}>{summary}</figcaption>
      <div aria-hidden="true" data-chart-type={chartType}>
        <ResponsiveContainer width="100%" height={height}>
          <ComposedChart data={data} margin={{ top: 24, right: 16, left: 0, bottom: 8 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="date" {...AXIS_PROPS} tickFormatter={(date) => format(parseISO(date), "d MMM")} minTickGap={compact ? 52 : 36} />
            <YAxis
              {...AXIS_PROPS}
              width={56}
              tickFormatter={(value) => fmtNumber(value)}
              domain={[0, "auto"]}
              tickCount={5}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip series={FORECAST_TOOLTIP_SERIES.map(series => ({ ...series, label: series.key === "actual" ? "Past sales" : series.key === "p50" ? "Future estimate" : "Model estimate range" }))} labelFormatter={(d) => format(parseISO(d), "MMM d, yyyy")} unit={unitLabel} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
            {!isBar && <Area type="linear" dataKey="band" stroke="none" fill={accent} fillOpacity={0.12} isAnimationActive={false} connectNulls />}
            {isBar ? <>
              <Bar dataKey="actual" name="Actual" fill="var(--chart-actual)" maxBarSize={32} isAnimationActive={false} />
              <Bar dataKey="p50" name="Expected" fill={accent} maxBarSize={32} isAnimationActive={false}>
                <ErrorBar dataKey="rangeError" width={4} strokeWidth={1} stroke="var(--text-subtle)" direction="y" />
              </Bar>
            </> : chartType === "area" ? <>
              <Area type="linear" dataKey="actual" name="Actual" stroke="var(--chart-actual)" fill="var(--chart-actual)" fillOpacity={0.1} strokeWidth={2} connectNulls={false} isAnimationActive={false} />
              <Area type="linear" dataKey="p50" name="Expected" stroke={accent} fill={accent} fillOpacity={0.1} strokeWidth={2} strokeDasharray="6 5" connectNulls={false} isAnimationActive={false} />
            </> : <>
            <Line
              type="linear"
              dataKey="actual"
              stroke="var(--chart-actual)"
              strokeWidth={2}
              dot={data.length <= 2 ? { r: 3 } : false}
              // A null bucket has no records: leave a gap rather than imply a value.
              connectNulls={false}
              isAnimationActive={false}
              name="Actual"
            />
            <Line
              type="linear"
              dataKey="p50"
              stroke={accent}
              strokeWidth={2}
              strokeDasharray="6 5"
              strokeLinecap="round"
              dot={data.length <= 2 ? { r: 3 } : false}
              connectNulls
              isAnimationActive={false}
              name="Expected"
            />
            </>}
            {hasActuals && forecastStart ? <>
              <ReferenceLine x={forecastStart} stroke="var(--border-strong)" strokeDasharray="3 4"
                label={{ value: "Past", position: "insideTopRight", fill: "var(--text-muted)", fontSize: 11 }} />
              <ReferenceLine x={forecastStart} stroke="none"
                label={{ value: "Estimate", position: "insideTopLeft", fill: "var(--text-muted)", fontSize: 11 }} />
            </> : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {rows.length > 0 && <p className="mt-2 text-xs leading-relaxed text-content-muted">{isBar ? "The thin lines show" : "The shaded area shows"} the model's estimate range. Real sales can still land outside it.</p>}
      {rows.length > 0 && <details className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-content-muted"><summary className="focus-ring cursor-pointer rounded py-1 font-medium text-content">{isBar ? "What does the range mean?" : "What does the shaded range mean?"}</summary><p className="mt-2">{rangeDescription}</p></details>}
      <details className="mt-3 border-t border-line pt-3 text-sm text-content-muted">
        <summary className="focus-ring cursor-pointer rounded py-1 font-medium text-content">See weekly values</summary>
        <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs tabular-nums">
            <caption className="sr-only">Weekly sales and estimates</caption>
            <thead className="sticky top-0 bg-surface-2 text-content"><tr>{["Week starting", "Past sales", "Future estimate", "Model range"].map(label => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{label}</th>)}</tr></thead>
            <tbody>{data.map(point => <tr key={point.date} className="border-t border-line">
              <th scope="row" className="whitespace-nowrap px-3 py-2 font-medium text-content">{dateText(point.date)}</th>
              <td className="px-3 py-2">{point.actual == null ? point.p50 == null ? "No records" : "—" : fmtNumber(point.actual)}</td>
              <td className="px-3 py-2">{point.p50 == null ? "—" : fmtNumber(point.p50)}</td>
              <td className="whitespace-nowrap px-3 py-2">{point.band ? `${fmtNumber(point.band[0])}–${fmtNumber(point.band[1])}` : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
});
