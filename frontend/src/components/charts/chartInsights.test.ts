import { describe, expect, it } from "vitest";
import { describeVsAverage, percentFromAverage, seriesStats } from "./chartInsights";

const points = (...values: (number | null)[]) => values.map((value, index) => ({ key: `p${index}`, value }));

describe("seriesStats", () => {
  it("returns null when nothing was recorded", () => {
    expect(seriesStats(points(null, null))).toBeNull();
    expect(seriesStats([])).toBeNull();
  });
  it("skips gaps but counts observed zeros", () => {
    const stats = seriesStats(points(10, null, 0, 20))!;
    expect(stats.total).toBe(30);
    expect(stats.count).toBe(3);
    expect(stats.average).toBe(10);
    expect(stats.lowest).toEqual({ key: "p2", value: 0 });
    expect(stats.highest).toEqual({ key: "p3", value: 20 });
    expect(stats.latest).toEqual({ key: "p3", value: 20 });
  });
  it("gives no highest or lowest with fewer than three values", () => {
    const stats = seriesStats(points(10, 20))!;
    expect(stats.highest).toBeNull();
    expect(stats.lowest).toBeNull();
  });
  it("gives no highest or lowest when every value is the same", () => {
    expect(seriesStats(points(5, 5, 5))!.highest).toBeNull();
  });
  it("breaks ties towards the most recent point", () => {
    const stats = seriesStats(points(9, 1, 9, 1))!;
    expect(stats.highest!.key).toBe("p2");
    expect(stats.lowest!.key).toBe("p3");
  });
});

describe("percentFromAverage", () => {
  it("is null when the average is zero", () => expect(percentFromAverage(5, 0)).toBeNull());
  it("is signed", () => {
    expect(percentFromAverage(120, 100)).toBe(20);
    expect(percentFromAverage(75, 100)).toBe(-25);
  });
});

describe("describeVsAverage", () => {
  it("speaks plainly", () => {
    expect(describeVsAverage(20)).toBe("20% above average");
    expect(describeVsAverage(-25.4)).toBe("25% below average");
    expect(describeVsAverage(0.2)).toBe("About average");
  });
});
