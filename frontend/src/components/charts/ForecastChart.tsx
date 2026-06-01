import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { useMemo } from "react";
import { format, parseISO } from "date-fns";
import type { ForecastRow } from "@/types/api";

interface Props {
  rows: ForecastRow[];
  history?: { date: string; actual: number }[];
  accent?: string;
  height?: number;
}

export const ForecastChart = ({
  rows,
  history,
  accent = "#7C3AED",
  height = 320,
}: Props) => {
  const data = useMemo(() => {
    const fcMap = new Map<string, ForecastRow>();
    rows.forEach((r) => fcMap.set(r.forecast_date, r));
    const allDates = new Set<string>([
      ...rows.map((r) => r.forecast_date),
      ...(history?.map((h) => h.date) ?? []),
    ]);
    return Array.from(allDates)
      .sort()
      .map((d) => {
        const f = fcMap.get(d);
        const h = history?.find((x) => x.date === d);
        return {
          date: d,
          actual: h?.actual ?? null,
          p10: f?.p10 ?? null,
          p50: f?.p50 ?? null,
          p90: f?.p90 ?? null,
          band: f ? [f.p10, f.p90] : null,
        };
      });
  }, [rows, history]);

  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="band" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.4} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.05} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 6" stroke="#e2e8f0" />
        <XAxis
          dataKey="date"
          tickFormatter={(d) => format(parseISO(d), "MMM d")}
          stroke="#94a3b8"
          tick={{ fontSize: 11, fill: "#64748b" }}
          tickLine={false}
        />
        <YAxis
          stroke="#94a3b8"
          tick={{ fontSize: 11, fill: "#64748b" }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          contentStyle={{
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 8,
            fontSize: 12,
            color: "#0f172a",
          }}
          labelStyle={{ color: "#0f172a" }}
          labelFormatter={(d) => format(parseISO(d as string), "MMM d, yyyy")}
        />
        <Area
          type="monotone"
          dataKey="band"
          stroke="none"
          fill="url(#band)"
          isAnimationActive={true}
          animationDuration={1000}
          animationEasing="ease-out"
        />
        <Line
          type="monotone"
          dataKey="actual"
          stroke="#334155"
          strokeWidth={2}
          dot={false}
          isAnimationActive={true}
          animationDuration={1200}
          animationEasing="ease-out"
          name="Actual"
        />
        <Line
          type="monotone"
          dataKey="p50"
          stroke={accent}
          strokeWidth={2.5}
          strokeDasharray="5 4"
          dot={false}
          isAnimationActive={true}
          animationDuration={1500}
          animationEasing="ease-out"
          name="Forecast (P50)"
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
};
