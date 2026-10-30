import { Info } from "@/components/ui/icons";

const QUANTILES = [
  {
    key: "P10",
    name: "Conservative",
    lead: "90% chance demand exceeds this.",
    body: "Use it to avoid over-ordering — the safe minimum to commit to.",
    best: "Best for: avoiding excess stock",
  },
  {
    key: "P50",
    name: "Expected",
    lead: "The median — your planning baseline.",
    body: "Demand is equally likely to be higher or lower than this number.",
    best: "Best for: everyday planning",
  },
  {
    key: "P90",
    name: "Optimistic",
    lead: "Only 10% chance demand exceeds this.",
    body: "Use it to size your safety stock so you're protected against demand spikes.",
    best: "Best for: safety stock target",
  },
];

/**
 * ForecastExplainer — always-visible inline quantile guide. The three cards
 * share one surface on purpose: a low or high quantile is neither good nor bad.
 */
export const ForecastExplainer = () => (
  <section aria-labelledby="forecast-explainer-title" className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-sm">
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <h2 id="forecast-explainer-title" className="t-card">How to Read These Forecasts</h2>
      <p className="text-xs text-content-subtle">Each SKU gets three numbers, not one</p>
    </div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {QUANTILES.map((q) => (
        <div key={q.key} className="rounded-xl border border-line bg-surface-2 p-4">
          <p className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-content">{q.key}</span>
            <span className="text-xs text-content-subtle">{q.name}</span>
          </p>
          <p className="mt-2 text-xs leading-relaxed text-content-muted">
            <strong className="font-semibold text-content">{q.lead}</strong> {q.body}
          </p>
          <p className="mt-2 text-xs font-medium text-content-subtle">{q.best}</p>
        </div>
      ))}
    </div>

    <p className="flex items-start gap-2 text-xs leading-relaxed text-content-muted">
      <Info size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-content-subtle" />
      <span>
        <strong className="font-semibold text-content">Planner tip:</strong> The gap between P10 and P90 is your
        uncertainty window. A <em>wide gap</em> means high demand volatility — carry more safety stock.
        A <em>narrow gap</em> means predictable demand — you can run leaner.
      </span>
    </p>
  </section>
);
