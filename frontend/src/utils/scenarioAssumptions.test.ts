import { describe, expect, it } from "vitest";
import { applyAssumptions, ASSUMED_MARKDOWN_ELASTICITY, hasAssumptions, LIMITS, NO_ASSUMPTIONS, weekFactor } from "./scenarioAssumptions";

const path = [10, 10, 10, 10];

describe("applyAssumptions", () => {
  it("leaves the scenario alone when nothing is assumed", () => {
    expect(hasAssumptions(NO_ASSUMPTIONS)).toBe(false);
    expect(LIMITS).toEqual({ seasonal: [-90, 200], markdown: [0, 70], promo: [0, 300] });
    expect(applyAssumptions(path, NO_ASSUMPTIONS)).toEqual({ adjusted: path, total: 40, changePct: 0, active: false });
  });

  it("lifts only the chosen weeks for a seasonal assumption", () => {
    const r = applyAssumptions(path, { ...NO_ASSUMPTIONS, seasonal: { pct: 20, fromWeek: 2, toWeek: 3 } });
    expect(r.adjusted).toEqual([10, 12, 12, 10]);
    expect(r.total).toBe(44);
    expect(r.changePct).toBeCloseTo(0.1);
    expect(r.active).toBe(true);
  });

  it("turns a markdown into extra units with the assumed elasticity", () => {
    expect(ASSUMED_MARKDOWN_ELASTICITY).toBe(1.2);
    const r = applyAssumptions(path, { ...NO_ASSUMPTIONS, markdown: { pct: 10, fromWeek: 3 } });
    expect(r.adjusted.map((v) => Math.round(v * 100) / 100)).toEqual([10, 10, 11.2, 11.2]);
  });

  it("multiplies levers that overlap", () => {
    const a = { seasonal: { pct: 50, fromWeek: 1, toWeek: 1 }, markdown: { pct: 0, fromWeek: 1 }, promo: { pct: 100, week: 1 } };
    expect(weekFactor(a, 1)).toBe(3);
  });

  it("never goes below zero units and handles a zero-unit base path", () => {
    expect(weekFactor({ ...NO_ASSUMPTIONS, seasonal: { pct: -150, fromWeek: 1, toWeek: 4 } }, 2)).toBe(0);
    expect(applyAssumptions([0, 0], { ...NO_ASSUMPTIONS, promo: { pct: 50, week: 1 } })).toEqual({
      adjusted: [0, 0],
      total: 0,
      changePct: 0,
      active: true,
    });
  });
});
