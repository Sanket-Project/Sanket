export interface StatPoint { key: string; value: number | null }
type Observed = { key: string; value: number };
export interface SeriesStats {
  total: number;
  count: number;
  average: number;
  /** Null with fewer than three values, or when every value is the same. */
  highest: Observed | null;
  lowest: Observed | null;
  latest: Observed;
}

/** Null values are gaps, not zero sales, so they are left out of every figure. */
export function seriesStats(points: StatPoint[]): SeriesStats | null {
  const observed = points.filter((point): point is Observed => point.value !== null);
  if (!observed.length) return null;
  const total = observed.reduce((sum, point) => sum + point.value, 0);
  // `>=` and `<=` let the most recent point win a tie.
  const highest = observed.reduce((best, point) => point.value >= best.value ? point : best);
  const lowest = observed.reduce((best, point) => point.value <= best.value ? point : best);
  const hasExtremes = observed.length >= 3 && highest.value !== lowest.value;
  return {
    total, count: observed.length, average: total / observed.length,
    highest: hasExtremes ? highest : null, lowest: hasExtremes ? lowest : null,
    latest: observed[observed.length - 1],
  };
}

export const percentFromAverage = (value: number, average: number): number | null =>
  average === 0 ? null : (value - average) / average * 100;

export function describeVsAverage(percent: number): string {
  const rounded = Math.round(Math.abs(percent));
  if (rounded === 0) return "About average";
  return `${rounded}% ${percent > 0 ? "above" : "below"} average`;
}
