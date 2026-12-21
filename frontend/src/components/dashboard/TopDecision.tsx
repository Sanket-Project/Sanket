import clsx from "clsx";
import { Link } from "react-router";
import type { Decision, DecisionTotals } from "@/api/decisions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Check, Target } from "@/components/ui/icons";

interface Props {
  decision?: Decision;
  totals?: DecisionTotals;
  failed: boolean;
  pending: boolean;
  image: string | null;
  formatMoney: (value: number) => string;
  readiness: { history: string; forecast: string; orders: string };
  buyPlanReady: boolean;
  onAccept: (id: string) => void;
  accepting: boolean;
  className?: string;
}

/** The most important open order decision (moved from the former "Stock actions" card; same copy and states). */
export function TopDecision({ decision, totals, failed, pending, image, formatMoney, readiness, buyPlanReady, onAccept, accepting, className }: Props) {
  const cover = decision?.inputs?.days_of_cover;
  const reasons = decision?.reasons ?? [];
  const description = decision ? "Based on recorded stock, demand and lead-time inputs."
    : failed ? "Order decisions could not be loaded. Use Refresh brief to retry."
    : pending ? "Loading decisions…"
    : buyPlanReady ? "See the buy plan for what to make. Decisions appear after Recompute."
    : "Add sales history and stock to prepare your next order.";
  const ordersDue = failed ? "Unavailable" : pending ? "Loading…"
    : `${(totals?.purchase_orders ?? 0).toLocaleString()} · ${(totals?.units_to_order ?? 0).toLocaleString()} units`;
  const atRisk = failed ? "Unavailable" : pending ? "Loading…" : totals?.revenue_protected == null ? "Unavailable" : formatMoney(totals.revenue_protected);
  return (
    <Card icon={<Target size={17} aria-hidden="true" />} hue="bronze" as="section" headingLevel={3} title="Top decision" description={failed && !decision ? <span role="alert">{description}</span> : description} data-has-decision={Boolean(decision)} className={clsx("flex flex-col", className)}>
      {decision ? (
        <>
          <div className="flex gap-3">
            {image && <img src={image} alt={`${decision.sku_code ?? "Recommended SKU"} product`} className="h-14 w-14 shrink-0 rounded-xl border border-line bg-surface object-cover" />}
            <div className="min-w-0">
              {decision.sku_code && <p className="font-mono text-xs text-content-muted">{decision.sku_code}</p>}
              <p className="font-heading text-lg font-semibold leading-snug text-content">{decision.headline}</p>
              <p className="mt-1 text-xs text-content-muted">
                {typeof cover === "number" ? `${cover.toFixed(0)} days cover` : "Coverage pending"} · Service level target:{" "}
                {typeof decision.inputs.service_level === "number" ? `${Math.round(decision.inputs.service_level * 100)}%` : "Unavailable"}
              </p>
            </div>
          </div>
          <details className="mt-3">
            <summary className="focus-ring cursor-pointer rounded text-xs font-semibold text-accent">Why this is happening</summary>
            {reasons.length
              ? <ul className="mt-2 space-y-1.5">{reasons.map((reason, index) => <li key={`${reason.code}-${index}`} className="text-sm text-content">{reason.text}</li>)}</ul>
              : <p className="mt-2 text-sm text-content-muted">No supporting reasons recorded. Review the decision inputs before acting.</p>}
          </details>
        </>
      ) : (
        <>
          {/* Only a successful, empty answer means no action was produced; loading and failed say so above. */}
          {!failed && !pending && <p className="text-xs text-content-subtle">No order recommendation is shown because Sanket has not produced an auditable action for this industry.</p>}
          <dl className="mt-2 grid gap-2">
            {([["Demand history", readiness.history], ["Forecast signal", readiness.forecast], ["Order action", readiness.orders]] as const).map(([label, value]) => (
              <div key={label} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
                <dt className="text-xs text-content-muted">{label}</dt>
                <dd className="text-sm font-semibold text-content">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3">
        <div><dt className="text-xs text-content-subtle">Orders due</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums text-content">{ordersDue}</dd></div>
        <div>
          <dt className="text-xs text-content-subtle">Revenue at risk</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-content">{atRisk}</dd>
          {!failed && !pending && totals?.revenue_protected == null && <dd className="text-xs text-content-muted">Needs a unit price for every open order</dd>}
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Link to={decision ? "/workspace/decisions" : "/workspace/inventory"} className="btn-secondary px-4 py-2.5 text-sm">{decision ? "Review order" : "Review inventory"}</Link>
        {decision && <Button icon={<Check size={14} />} onClick={() => onAccept(decision.id)} loading={accepting}>Accept recommendation</Button>}
      </div>
    </Card>
  );
}
