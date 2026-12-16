import { weeksText } from "@/components/charts/forecastAggregate";
import { fmtDate } from "@/utils/format";

/** The last day of sales data, from the exclusive Monday cutoff ("2026-10-26" → "2026-10-25"). */
function lastSalesDay(historyEnd: string): string {
  const day = new Date(`${historyEnd}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/**
 * Plain words for a forecast that starts weeks after the sales data ends:
 * the model also projected the weeks in between. Null when there is no gap.
 * "Complete weeks" stays true when a cut-short final week was left out.
 */
export function historyGapText(
  historyEnd?: string | null, bridgedWeeks?: number | null, firstForecastWeek?: string | null,
): string | null {
  if (!historyEnd || !bridgedWeeks || bridgedWeeks < 1) return null;
  const starts = firstForecastWeek ? `the week of ${fmtDate(firstForecastWeek.slice(0, 10))}` : "this week";
  return `Your sales data has complete weeks up to ${fmtDate(lastSalesDay(historyEnd))}. The forecast starts ${starts}, so it also covers the ${weeksText(bridgedWeeks)} in between. Upload newer sales to make it sharper.`;
}
