import { format, parseISO } from "date-fns";
import type { ForecastRow } from "@/types/api";
import { fmtNumber } from "@/utils/format";
import type { TooltipSeries } from "@/components/charts/kit";
import { percentFromAverage } from "@/components/charts/chartInsights";

/** One history bucket. `actual: null` means no records, not zero sales. */
export interface HistoryPoint {
  date: string;
  actual: number | null;
}

/**
 * History as the chart plots it.
 *
 * Observed zero-sales weeks are kept — dropping them made intermittent demand
 * look continuous. A null bucket (before the first recorded sale) stays a gap.
 * Negative values would be returns netted against sales; units are gross, so a
 * negative bucket is not demand and is excluded.
 */
export function prepareHistory(history: HistoryPoint[] | undefined): HistoryPoint[] {
  return (history ?? []).filter(
    (point) => point.actual === null || (Number.isFinite(point.actual) && point.actual >= 0),
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Screen-reader summary: the real extremes, not the first and last points. */
export function chartSummary(rows: ForecastRow[], history: HistoryPoint[]): string {
  if (!rows.length) return "No forecast data available.";
  const values = rows.map((row) => row.p50);
  const first = rows[0];
  const last = rows[rows.length - 1];
  const parts = [
    `Expected demand from ${format(parseISO(first.forecast_date), "MMM d")} to ` +
      `${format(parseISO(last.forecast_date), "MMM d, yyyy")}: lowest ${fmtNumber(Math.min(...values))}, ` +
      `highest ${fmtNumber(Math.max(...values))} units.`,
  ];
  const zero = history.filter((point) => point.actual === 0).length;
  const missing = history.filter((point) => point.actual === null).length;
  if (zero) parts.push(`History includes ${plural(zero, "week")} with zero sales.`);
  if (missing) parts.push(`${plural(missing, "week")} with no records ${missing === 1 ? "is" : "are"} shown as a gap.`);
  return parts.join(" ");
}

export interface ForecastInsights {
  first: ForecastRow;
  expectedTotal: number;
  recentAverage: number | null;
  headline: string;
}

/** Weeks behind the "recent" average. Short enough to reflect current demand. */
const RECENT_WEEKS = 4;

/**
 * Names the first forecast week by date, because a stale forecast's first week
 * may not be next week. Only P50 is totalled: bounds do not add across weeks.
 */
export function forecastInsights(rows: ForecastRow[], history: HistoryPoint[]): ForecastInsights | null {
  if (!rows.length) return null;
  const ordered = [...rows].sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
  const first = ordered[0];
  const recent = [...history].sort((a, b) => a.date.localeCompare(b.date))
    .filter((point) => point.actual !== null && point.date.slice(0, 10) < first.forecast_date).slice(-RECENT_WEEKS);
  const recentAverage = recent.length ? recent.reduce((sum, point) => sum + point.actual!, 0) / recent.length : null;
  const change = recentAverage === null ? null : percentFromAverage(first.p50, recentAverage);
  const rounded = change === null ? null : Math.round(change);
  const comparison = rounded === null ? "" : rounded === 0 ? ", about the same as the recent weekly average"
    : `, ${Math.abs(rounded)}% ${rounded > 0 ? "more" : "less"} than the recent weekly average`;
  return {
    first, recentAverage,
    expectedTotal: rows.reduce((sum, row) => sum + row.p50, 0),
    headline: `In the week of ${format(parseISO(first.forecast_date), "d MMM")}, we expect about ${fmtNumber(first.p50)} units${comparison}.`,
  };
}

/** Tooltip rows for ForecastChart: actual, expected, then the P10–P90 band as one range. */
export const FORECAST_TOOLTIP_SERIES: TooltipSeries[] = [
  { key: "actual", label: "Actual", kind: "actual" },
  { key: "p50", label: "Expected", kind: "expected" },
  { key: "band", label: "80% model interval", kind: "range" },
];
