import { describe, expect, it } from "vitest";
import { aggregateForecast, busiestWeek, describeChange, sourceLabel, weekStartLabel } from "./forecastAggregate";

const row = (sku_id: string, forecast_date: string, p50: number) => ({ sku_id, forecast_date, p10: p50 - 1, p50, p90: p50 + 1 });

describe("forecast aggregation", () => {
  it("sums SKUs into one portfolio row per week, in date order", () => {
    expect(aggregateForecast([row("a", "2026-12-28", 5), row("b", "2026-12-21", 10), row("a", "2026-12-21", 5)])).toEqual([
      { sku_id: "portfolio", forecast_date: "2026-12-21", p10: 13, p50: 15, p90: 17 },
      { sku_id: "portfolio", forecast_date: "2026-12-28", p10: 4, p50: 5, p90: 6 },
    ]);
  });

  it("finds the busiest week", () => {
    expect(busiestWeek([row("p", "2026-12-14", 9), row("p", "2026-12-21", 30), row("p", "2026-12-28", 12)])).toEqual({ date: "2026-12-21", units: 30 });
    expect(busiestWeek([])).toBeNull();
  });

  it("labels a Monday week start the way people say it", () => {
    expect(weekStartLabel("2026-12-21")).toBe("21 Dec");
  });

  it("describes change in plain words, and never invents a comparison", () => {
    expect(describeChange(0.08, 12, false)).toEqual({ direction: "up", text: "8% more than the last 12 recorded weeks." });
    expect(describeChange(-0.2, 1, false)).toEqual({ direction: "down", text: "20% fewer than the last 1 recorded week." });
    expect(describeChange(0.004, 12, false).direction).toBe("flat");
    expect(describeChange(null, 12, false).text).toBe("Not enough recorded history to compare.");
    expect(describeChange(0.3, 12, true).text).toBe("Recorded history unavailable to compare.");
    // History that is still loading is not "not enough history".
    expect(describeChange(null, 12, false, true)).toEqual({ direction: null, text: "Loading recorded history…" });
  });

  it("names the source honestly", () => {
    expect(sourceLabel(undefined)).toBe("Source not recorded");
    expect(sourceLabel("hybrid-trend-fused")).toBe("Hybrid trend-adjusted");
    expect(sourceLabel("chronos_zero_shot")).toBe("Chronos zero-shot");
  });
});
