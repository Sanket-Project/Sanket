import { describe, expect, it } from "vitest";
import { percentChange, sparklinePaths } from "@/utils/salesComparison";

describe("percentChange", () => {
  it("returns the fractional change against the earlier value", () => {
    expect(percentChange(150, 100)).toBeCloseTo(0.5);
    expect(percentChange(80, 100)).toBeCloseTo(-0.2);
    expect(percentChange(100, 100)).toBe(0);
  });

  it("has no answer without a positive earlier value", () => {
    expect(percentChange(50, 0)).toBeNull();
    expect(percentChange(50, null)).toBeNull();
    expect(percentChange(null, 100)).toBeNull();
    expect(percentChange(50, -10)).toBeNull();
  });
});

describe("sparklinePaths", () => {
  const box = { width: 100, height: 40, pad: 4 };

  it("draws nothing for fewer than two recorded points", () => {
    expect(sparklinePaths([], box)).toBeNull();
    expect(sparklinePaths([5], box)).toBeNull();
    expect(sparklinePaths([null, null, 7], box)).toBeNull();
  });

  it("puts the highest value at the top and the lowest at the bottom", () => {
    const paths = sparklinePaths([10, 30, 20], box)!;
    expect(paths.line).toBe("M0,36 L50,4 L100,20");
  });

  it("centres a flat series instead of dividing by zero", () => {
    expect(sparklinePaths([5, 5, 5], box)!.line).toBe("M0,20 L50,20 L100,20");
  });

  it("starts at the first recorded point, since earlier gaps are not sales", () => {
    const paths = sparklinePaths([null, null, 10, 20], box)!;
    expect(paths.line).toBe("M0,36 L100,4");
  });

  it("keeps an observed zero as a point on the line", () => {
    expect(sparklinePaths([0, 10], box)!.line).toBe("M0,36 L100,4");
  });

  it("closes the area down to the baseline", () => {
    expect(sparklinePaths([10, 30], box)!.area).toBe("M0,36 L100,4 L100,40 L0,40 Z");
  });
});
