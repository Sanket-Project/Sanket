import type { ForecastRow } from "@/types/api";
import { describeSource } from "@/utils/forecastPresentation";

/**
 * Portfolio line = sum of per-SKU P50s (exact for expectations). The band is the
 * sum of per-SKU P10s and P90s, which is NOT a calibrated portfolio P10–P90: summed
 * quantiles assume every SKU lands in its tail together. Label it as exactly that.
 */
export function aggregateForecast(rows: ForecastRow[]): ForecastRow[] {
  const byDate = new Map<string, ForecastRow>();
  for (const row of rows) {
    const current = byDate.get(row.forecast_date) ?? { sku_id: "portfolio", forecast_date: row.forecast_date, p10: 0, p50: 0, p90: 0 };
    current.p10 += row.p10;
    current.p50 += row.p50;
    current.p90 += row.p90;
    byDate.set(row.forecast_date, current);
  }
  return Array.from(byDate.values()).sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
}

export function busiestWeek(rows: ForecastRow[]): { date: string; units: number } | null {
  return rows.reduce<{ date: string; units: number } | null>(
    (best, row) => (!best || row.p50 > best.units ? { date: row.forecast_date, units: row.p50 } : best), null);
}

/** "21 Dec" for a week starting on that Monday (UTC, like the forecast calendar). */
export function weekStartLabel(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

/** "1 week", "12 weeks". */
export const weeksText = (n: number) => `${n} week${n === 1 ? "" : "s"}`;

export interface ChangeDescription { direction: "up" | "down" | "flat" | null; text: string }

/** Expected demand against the same number of recorded weeks just before it. Loading and failed history are never "not enough". */
export function describeChange(change: number | null, weeks: number, historyFailed: boolean, historyPending = false): ChangeDescription {
  const span = `the last ${weeks} recorded week${weeks === 1 ? "" : "s"}`;
  if (historyFailed) return { direction: null, text: "Recorded history unavailable to compare." };
  if (historyPending) return { direction: null, text: "Loading recorded history…" };
  if (change == null) return { direction: null, text: "Not enough recorded history to compare." };
  if (Math.abs(change) < 0.01) return { direction: "flat", text: `About the same as ${span}.` };
  const pct = Math.round(Math.abs(change) * 100);
  return change > 0 ? { direction: "up", text: `${pct}% more than ${span}.` } : { direction: "down", text: `${pct}% fewer than ${span}.` };
}

/** The pill on a forecast headline. Never assumed: an absent source says so. */
export function sourceLabel(source?: string | null): string {
  if (!source) return "Source not recorded";
  if (source === "hybrid-trend-fused") return "Hybrid trend-adjusted";
  return describeSource(source).short;
}
