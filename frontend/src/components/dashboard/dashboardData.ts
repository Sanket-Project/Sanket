import type { HistoryPoint } from "@/components/charts/forecastChartData";
import { percentChange } from "@/utils/salesComparison";

/**
 * Weekly actuals on the forecast's calendar (Monday 00:00 UTC buckets).
 *
 * The forecast is weekly, so plotting daily actuals beside it compared a day
 * of sales with a week of demand. The bucket containing "now" is still filling
 * up and would read as a sudden drop, so only complete weeks are returned.
 * `null` (no records yet) is kept distinct from an observed zero week.
 *
 * `historyEnd` is where the forecast's sales history ended (exclusive Monday).
 * From there on, the trailing weeks with no sales were never uploaded, so
 * they are no data rather than zero sales; so is the cut-short week the
 * forecast left out when it is also the last week with sales. Sales uploaded
 * after the forecast was made stay visible.
 */
export function weeklyHistory(response: {
  current_bucket?: string | null;
  series: Array<{ bucket: string; units_sold: number | null }>;
}, historyEnd?: string | null): HistoryPoint[] {
  const end = historyEnd?.slice(0, 10);
  const weeks = response.series.filter((point) => point.bucket !== response.current_bucket);
  const lastSale = weeks.reduce<string | null>(
    (latest, point) => ((point.units_sold ?? 0) > 0 ? point.bucket.slice(0, 10) : latest), null);
  const noData = (bucket: string) => Boolean(end && bucket >= end
    && (lastSale === null || bucket > lastSale || (bucket === end && bucket === lastSale)));
  return weeks.map((point) => ({
    date: point.bucket,
    actual: noData(point.bucket.slice(0, 10)) ? null : point.units_sold,
  }));
}

/**
 * Expected demand over the forecast horizon against the same number of recorded
 * weeks just before it. `recorded` and `change` are null unless every one of
 * those weeks has records: a week before the first sale is no data, not a zero,
 * and comparing against a short window would invent growth.
 */
export function forecastOutlook(
  forecast: Array<{ p50: number }>,
  history: HistoryPoint[],
): { expected: number; recorded: number | null; change: number | null } {
  const expected = forecast.reduce((sum, row) => sum + row.p50, 0);
  const window = history.slice(-forecast.length);
  const complete = forecast.length > 0 && window.length === forecast.length && window.every((point) => point.actual !== null);
  const recorded = complete ? window.reduce((sum, point) => sum + (point.actual as number), 0) : null;
  return { expected, recorded, change: percentChange(expected, recorded) };
}

export interface WeekdayStat {
  label: string;
  /** Mean units per recorded day; null when no such weekday has records. */
  average: number | null;
  observedDays: number;
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Units per weekday from a daily series, Monday first.
 *
 * Averages rather than totals: a 30-day window holds four or five of each
 * weekday, so totals would crown whichever weekday occurs more often. The day
 * still filling up and days before the first sale are skipped; an observed
 * zero counts. Buckets are UTC midnights, matching the API.
 */
export function weekdayActivity(response: {
  current_bucket?: string | null;
  series: Array<{ bucket: string; units_sold: number | null }>;
}): { days: WeekdayStat[]; busiest: number | null } {
  const sums = WEEKDAY_LABELS.map(() => ({ units: 0, count: 0 }));
  for (const point of response.series) {
    if (point.units_sold == null || point.bucket === response.current_bucket) continue;
    const utcDay = new Date(`${point.bucket.slice(0, 10)}T00:00:00Z`).getUTCDay();
    const slot = sums[(utcDay + 6) % 7];
    slot.units += point.units_sold;
    slot.count += 1;
  }
  const days = sums.map(({ units, count }, index) => ({
    label: WEEKDAY_LABELS[index],
    average: count ? units / count : null,
    observedDays: count,
  }));
  let busiest: number | null = null;
  days.forEach((stat, index) => {
    if (stat.average == null) return;
    if (busiest == null || stat.average > (days[busiest].average as number)) busiest = index;
  });
  return { days, busiest };
}
