import { describe, expect, it } from "vitest";
import { forecastOutlook, weekdayActivity } from "@/components/dashboard/dashboardData";

const expectedWeeks = (...p50: number[]) => p50.map((value, i) => ({ p50: value, forecast_date: `2026-11-0${i + 1}` }));
const recordedWeeks = (...actual: (number | null)[]) => actual.map((value, i) => ({ date: `2026-09-0${i + 1}`, actual: value }));

describe("forecastOutlook", () => {
  it("compares expected demand with the same number of recorded weeks just before it", () => {
    const outlook = forecastOutlook(expectedWeeks(55, 55), recordedWeeks(10, 50, 50));
    expect(outlook).toEqual({ expected: 110, recorded: 100, change: 0.1 });
  });

  it("offers no comparison when any of those recorded weeks has no records or there are too few", () => {
    expect(forecastOutlook(expectedWeeks(5, 5), recordedWeeks(null, 8)).change).toBeNull();
    expect(forecastOutlook(expectedWeeks(5, 5, 5), recordedWeeks(8, 8)).change).toBeNull();
  });

  it("offers no percentage against a recorded total of zero", () => {
    expect(forecastOutlook(expectedWeeks(5), recordedWeeks(0))).toEqual({ expected: 5, recorded: 0, change: null });
  });
});

// 2026-10-05 is a Monday, so 2026-10-12 and 2026-10-19 are Mondays too.
const day = (bucket: string, units_sold: number | null) => ({ bucket, units_sold });

describe("weekdayActivity", () => {
  it("averages units per recorded day, Monday first, so a weekday that occurs more often is not inflated", () => {
    const { days } = weekdayActivity({
      current_bucket: "2026-10-21",
      series: [
        day("2026-10-05", 10), // Mon
        day("2026-10-12", 30), // Mon
        day("2026-10-19", 20), // Mon
        day("2026-10-06", 8),  // Tue
        day("2026-10-13", 4),  // Tue
      ],
    });

    expect(days.map((d) => d.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(days[0]).toMatchObject({ average: 20, observedDays: 3 });
    expect(days[1]).toMatchObject({ average: 6, observedDays: 2 });
  });

  it("drops the still-filling current day and days with no records, but keeps an observed zero", () => {
    const { days } = weekdayActivity({
      current_bucket: "2026-10-13",
      series: [
        day("2026-10-06", 0),    // Tue, observed zero
        day("2026-10-13", 99),   // Tue, current (partial) day
        day("2026-10-07", null), // Wed, before the first sale
      ],
    });

    expect(days[1]).toMatchObject({ average: 0, observedDays: 1 });
    expect(days[2]).toMatchObject({ average: null, observedDays: 0 });
  });

  it("names the busiest weekday, and none when nothing has been recorded", () => {
    const busy = weekdayActivity({
      series: [day("2026-10-05", 5), day("2026-10-08", 40), day("2026-10-09", 12)],
    });
    expect(busy.busiest).toBe(3); // Thursday

    const empty = weekdayActivity({ series: [day("2026-10-05", null)] });
    expect(empty.busiest).toBeNull();
  });
});
