/**
 * The planner's own assumptions on top of a hybrid scenario (spec E-D1).
 * Browser-only arithmetic on weekly units; never sent to the server and never
 * used by decisions. Every number it produces is labelled as an assumption.
 */

/** Units rise 1.2 % per 1 % off — the simulator's DEFAULT_PRICE_ELASTICITY (−1.2). */
export const ASSUMED_MARKDOWN_ELASTICITY = 1.2;

export interface Assumptions {
  seasonal: { pct: number; fromWeek: number; toWeek: number };
  markdown: { pct: number; fromWeek: number };
  promo: { pct: number; week: number };
}

export const NO_ASSUMPTIONS: Assumptions = {
  seasonal: { pct: 0, fromWeek: 1, toWeek: 1 },
  markdown: { pct: 0, fromWeek: 1 },
  promo: { pct: 0, week: 1 },
};

export const LIMITS = { seasonal: [-90, 200], markdown: [0, 70], promo: [0, 300] } as const;

export const hasAssumptions = (a: Assumptions) => a.seasonal.pct !== 0 || a.markdown.pct !== 0 || a.promo.pct !== 0;

export function weekFactor(a: Assumptions, week: number): number {
  const seasonal = week >= a.seasonal.fromWeek && week <= a.seasonal.toWeek ? 1 + a.seasonal.pct / 100 : 1;
  const markdown = week >= a.markdown.fromWeek ? 1 + (a.markdown.pct / 100) * ASSUMED_MARKDOWN_ELASTICITY : 1;
  const promo = week === a.promo.week ? 1 + a.promo.pct / 100 : 1;
  return Math.max(0, seasonal * markdown * promo);
}

export function applyAssumptions(path: number[], a: Assumptions) {
  const adjusted = path.map((units, i) => units * weekFactor(a, i + 1));
  const base = path.reduce((sum, v) => sum + v, 0);
  const total = adjusted.reduce((sum, v) => sum + v, 0);
  return { adjusted, total, changePct: base > 0 ? (total - base) / base : 0, active: hasAssumptions(a) };
}
