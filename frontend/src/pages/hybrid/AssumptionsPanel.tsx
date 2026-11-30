import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { IndustryCode } from "@/types/api";
import { fmtNumber } from "@/utils/format";
import { applyAssumptions, ASSUMED_MARKDOWN_ELASTICITY, LIMITS, NO_ASSUMPTIONS, type Assumptions } from "@/utils/scenarioAssumptions";

const SEASON_HINT: Partial<Record<IndustryCode, string>> = { fashion: "e.g. Diwali or wedding season" };
const keyFor = (industry: IndustryCode) => `sanket.hybrid.assumptions.${industry}`;

function load(industry: IndustryCode): Assumptions {
  try {
    const raw = window.localStorage.getItem(keyFor(industry));
    if (!raw) return NO_ASSUMPTIONS;
    const parsed = JSON.parse(raw) as Partial<Assumptions>;
    return {
      seasonal: { ...NO_ASSUMPTIONS.seasonal, ...(parsed.seasonal ?? {}) },
      markdown: { ...NO_ASSUMPTIONS.markdown, ...(parsed.markdown ?? {}) },
      promo: { ...NO_ASSUMPTIONS.promo, ...(parsed.promo ?? {}) },
    };
  } catch {
    return NO_ASSUMPTIONS;
  }
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

/** The planner's own levers on top of the signal scenario. Browser-only; always labelled. */
export function AssumptionsPanel({ basePath, horizonWeeks, industry }: { basePath: number[]; horizonWeeks: number; industry: IndustryCode }) {
  const [a, setA] = useState<Assumptions>(() => load(industry));
  useEffect(() => {
    try { window.localStorage.setItem(keyFor(industry), JSON.stringify(a)); } catch { /* storage off: not remembered */ }
  }, [a, industry]);
  const week = (v: string) => clamp(Number(v), [1, Math.max(1, horizonWeeks)]);
  const result = applyAssumptions(basePath, a);
  const changed = result.adjusted.map((v, i) => ({ week: i + 1, base: basePath[i], with: v })).filter((r) => Math.abs(r.with - r.base) > 1e-9);

  return (
    <section aria-label="Your assumptions" className="space-y-4 rounded-2xl p-5 surface-glass">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="t-card">Your assumptions</h3>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-200">Your assumption · not validated</span>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-2">
          <Input label="Seasonal lift (%)" hint={SEASON_HINT[industry]} type="number" min={LIMITS.seasonal[0]} max={LIMITS.seasonal[1]} value={a.seasonal.pct}
            onChange={(e) => setA({ ...a, seasonal: { ...a.seasonal, pct: clamp(Number(e.target.value), LIMITS.seasonal) } })} />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Seasonal lift from week" type="number" min={1} max={horizonWeeks} value={a.seasonal.fromWeek} onChange={(e) => setA({ ...a, seasonal: { ...a.seasonal, fromWeek: week(e.target.value) } })} />
            <Input label="Seasonal lift to week" type="number" min={1} max={horizonWeeks} value={a.seasonal.toWeek} onChange={(e) => setA({ ...a, seasonal: { ...a.seasonal, toWeek: week(e.target.value) } })} />
          </div>
        </div>
        <div className="space-y-2">
          <Input label="Markdown (% off)" hint={`Each 1% off is assumed to sell ${ASSUMED_MARKDOWN_ELASTICITY}% more units.`} type="number" min={LIMITS.markdown[0]} max={LIMITS.markdown[1]} value={a.markdown.pct}
            onChange={(e) => setA({ ...a, markdown: { ...a.markdown, pct: clamp(Number(e.target.value), LIMITS.markdown) } })} />
          <Input label="Markdown from week" type="number" min={1} max={horizonWeeks} value={a.markdown.fromWeek} onChange={(e) => setA({ ...a, markdown: { ...a.markdown, fromWeek: week(e.target.value) } })} />
        </div>
        <div className="space-y-2">
          <Input label="Promotion lift (%)" type="number" min={LIMITS.promo[0]} max={LIMITS.promo[1]} value={a.promo.pct}
            onChange={(e) => setA({ ...a, promo: { ...a.promo, pct: clamp(Number(e.target.value), LIMITS.promo) } })} />
          <Input label="Promotion week" type="number" min={1} max={horizonWeeks} value={a.promo.week} onChange={(e) => setA({ ...a, promo: { ...a.promo, week: week(e.target.value) } })} />
        </div>
      </div>
      {result.active ? (
        <>
          <p className="text-sm font-medium text-content">
            With your assumptions: {fmtNumber(Math.round(result.total))} units ({result.changePct >= 0 ? "+" : ""}{(result.changePct * 100).toFixed(1)}% vs the base scenario)
          </p>
          {changed.length > 0 && (
            <table className="w-full max-w-md text-left text-xs">
              <thead><tr className="text-content-subtle"><th className="py-1">Week</th><th>Base</th><th>With your assumptions</th></tr></thead>
              <tbody>{changed.map((r) => <tr key={r.week}><td className="py-1">{r.week}</td><td>{fmtNumber(Math.round(r.base))}</td><td>{fmtNumber(Math.round(r.with))}</td></tr>)}</tbody>
            </table>
          )}
        </>
      ) : (
        <p className="text-sm text-content-subtle">No assumptions yet. Add what you know about the season, markdowns or promotions.</p>
      )}
      <p className="text-xs text-content-subtle">Markdowns lower the price per unit; revenue is not shown here.</p>
      <Button size="sm" variant="secondary" onClick={() => setA(NO_ASSUMPTIONS)}>Reset assumptions</Button>
    </section>
  );
}
