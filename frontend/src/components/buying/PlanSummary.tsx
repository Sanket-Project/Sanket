import type { ReactNode } from 'react';
import type { Horizon, PlanSummary } from '@/api/buyingSheet';
import { AlertOctagon, AlertTriangle, ShoppingCart } from '@/components/ui/icons';
import { useFormattedCurrency } from '@/hooks/useFormattedCurrency';
import { HorizonToggle } from './HorizonToggle';

const n = (value: number) => value.toLocaleString();
const count = (value: number, one: string, many = `${one}s`) => `${n(value)} ${value === 1 ? one : many}`;

/** Expected demand, split into where it is covered from. Segments add up to the demand for every known size. */
const PARTS = [
  { key: 'from_stock', label: 'Covered by stock', swatch: 'bg-slate-300 dark:bg-slate-500' },
  { key: 'from_on_order', label: 'Already on order', swatch: 'bg-emerald-200 dark:bg-emerald-800' },
  { key: 'units_to_make', label: 'To make', swatch: 'bg-[var(--rp-accent)]' },
] as const;

function Headline({ summary, horizon }: { summary: PlanSummary; horizon: Horizon }) {
  if (summary.units_to_make > 0) {
    return <div>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-heading text-[2.5rem] font-semibold leading-none tracking-tight tabular-nums text-[var(--rp-text)]">{n(summary.units_to_make)}</span>{' '}
        <span className="text-lg font-medium text-[var(--rp-text)]">units to make</span>
      </p>
      <p className="mt-1.5 text-sm text-[var(--rp-muted)]">across {count(summary.colours_to_make, 'colour')} in {count(summary.articles_to_make, 'article')}</p>
    </div>;
  }
  // Nothing known is not the same as nothing needed.
  if (summary.demand === 0 && summary.unknown_sizes > 0) {
    return <div>
      <p className="t-section">Units to make could not be worked out</p>
      <p className="mt-1 text-sm text-[var(--rp-muted)]">Every size needs a forecast and up-to-date stock first.</p>
    </div>;
  }
  return <div>
    <p className="t-section">Nothing to make for the next {horizon} days</p>
    <p className="mt-1 text-sm text-[var(--rp-muted)]">{summary.demand > 0 ? 'Stock and orders already cover expected demand.' : 'No demand is expected for these articles.'}</p>
  </div>;
}

function DemandBar({ summary, horizon }: { summary: PlanSummary; horizon: Horizon }) {
  const total = PARTS.reduce((sum, part) => sum + summary[part.key], 0);
  if (!total) return null;
  return <div className="space-y-2.5">
    <p className="text-sm text-[var(--rp-text)]">Expected demand: <strong className="font-semibold tabular-nums">{n(summary.demand)} units</strong> over the next {horizon} days</p>
    <div aria-hidden="true" className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--rp-band)]">
      {PARTS.map(part => summary[part.key] > 0 && <span key={part.key} className={`${part.swatch} h-full min-w-[3px]`}
        style={{ flex: `${summary[part.key]} 1 0%` }} />)}
    </div>
    <ul aria-label="Where expected demand is covered from" className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[var(--rp-muted)]">
      {PARTS.map(part => <li key={part.key} className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-sm ${part.swatch}`} />
        {part.label}{' '}
        <strong className="font-semibold tabular-nums text-[var(--rp-text)]">{n(summary[part.key])}</strong>
      </li>)}
    </ul>
  </div>;
}

function Fact({ icon, hue = 'teal', term, value, note, children }: { icon: ReactNode; hue?: 'teal' | 'bronze' | 'terracotta'; term: string; value: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return <div className="min-w-0 rounded-lg border border-[var(--rp-line)] bg-[var(--rp-band)] px-3.5 py-3">
    <dt className="flex items-center gap-2 text-xs font-medium text-[var(--rp-muted)]">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg tone-soft tone-icon tone-${hue}`}>{icon}</span>{term}</dt>
    <dd className="mt-1 text-base font-semibold tabular-nums text-[var(--rp-text)]">{value}</dd>
    {note && <dd className="mt-0.5 text-xs text-[var(--rp-muted)]">{note}</dd>}
    {children && <dd className="mt-1.5">{children}</dd>}
  </div>;
}

/** No size could be worked out, so every total on the panel would be a guess. */
const allUnknown = (summary: PlanSummary) => summary.units_to_make === 0 && summary.demand === 0 && summary.unknown_sizes > 0;

function CostFact({ summary }: { summary: PlanSummary }) {
  const { formatPrice, conversionNote } = useFormattedCurrency();
  const icon = <ShoppingCart size={14} aria-hidden="true" />;
  if (summary.cost_reason === 'unknown_units' || allUnknown(summary)) {
    return <Fact icon={icon} term="Estimated cost" value="Not known" note="No size could be worked out" />;
  }
  if (summary.cost_reason === 'missing_cost') {
    return <Fact icon={icon} term="Estimated cost" value={<span className="text-sm">Add unit costs to see the cost</span>}
      note={`${count(summary.sizes_missing_cost, 'size')} ${summary.sizes_missing_cost === 1 ? 'has' : 'have'} no unit cost`} />;
  }
  if (summary.cost_reason === 'mixed_currency') {
    return <Fact icon={icon} term="Estimated cost" value={<span className="text-sm">Costs use more than one currency</span>}
      note="Give these SKUs one currency to see a total" />;
  }
  if (summary.cost === null) return <Fact icon={icon} term="Estimated cost" value="Not known" />;
  if (summary.units_to_make === 0) return <Fact icon={icon} term="Estimated cost" value="Nothing to buy" />;
  const converted = conversionNote(summary.cost_currency);
  return <Fact icon={icon} term="Estimated cost" value={formatPrice(summary.cost, summary.cost_currency, { compact: true })}
    note={<>At unit cost, for the units to make{converted && <span className="block">{converted}</span>}</>} />;
}

interface Props {
  summary: PlanSummary;
  /** The horizon selected in the toggle. */
  horizon: Horizon;
  /** The horizon the numbers were worked out for; it lags `horizon` while a new sheet loads. */
  planHorizon: Horizon;
  loading: boolean;
  onHorizon: (horizon: Horizon) => void;
  onShowSoldOut: () => void;
  /** When the forecast and the sheet were last worked out, shown under the title. */
  meta?: ReactNode;
  /** Page actions (exports), kept on the card's title row so the page needs no header row. */
  actions?: ReactNode;
}

/** The buy plan in one glance: how much to make, where demand is already covered, and what needs care. */
export function PlanSummaryPanel({ summary, horizon, planHorizon, loading, onHorizon, onShowSoldOut, meta, actions }: Props) {
  const soldOut = summary.sold_out_sizes;
  const unknown = allUnknown(summary);
  return <section aria-labelledby="plan-summary-title" aria-busy={loading}
    className={`rounded-xl border border-[var(--rp-line)] bg-[var(--rp-bg)] p-5 transition-opacity duration-fast ${loading ? 'opacity-60' : ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 id="plan-summary-title" className="t-card">Your plan for the next {planHorizon} days</h2>
        {meta && <p className="mt-0.5 text-xs text-[var(--rp-muted)]">{meta}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <HorizonToggle value={horizon} onChange={onHorizon} />
        {actions}
      </div>
    </div>
    <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(15rem,1fr)]">
      <div className="min-w-0 space-y-5">
        <Headline summary={summary} horizon={planHorizon} />
        <DemandBar summary={summary} horizon={planHorizon} />
        {(summary.unknown_sizes > 0 && summary.demand > 0) || summary.surplus > 0 ? <div className="space-y-1 text-xs text-[var(--rp-muted)]">
          {summary.unknown_sizes > 0 && summary.demand > 0 && <p>{count(summary.unknown_sizes, 'size')} could not be worked out. {summary.unknown_sizes === 1 ? 'It is' : 'They are'} not in these totals or the export.</p>}
          {summary.surplus > 0 && <p>{n(summary.surplus)} extra units sit in sizes that already have enough. One size can't stand in for another, so they don't lower the units to make.</p>}
        </div> : null}
      </div>
      <dl className="grid content-start gap-3 sm:grid-cols-3 lg:grid-cols-1">
        <Fact hue="terracotta" icon={<AlertOctagon size={14} aria-hidden="true" />} term="Sold out, still selling"
          value={unknown ? 'Not known' : soldOut ? count(soldOut, 'size') : 'None'}>
          {!unknown && soldOut > 0 && <button type="button" onClick={onShowSoldOut}
            className="focus-ring rounded text-xs font-medium text-[var(--rp-text)] underline underline-offset-2">
            Show broken sizes in the table</button>}
        </Fact>
        <Fact hue="bronze" icon={<AlertTriangle size={14} aria-hidden="true" />} term="Running low"
          value={unknown ? 'Not known' : summary.low_sizes ? count(summary.low_sizes, 'size') : 'None'} note="Under 7 days of stock left" />
        <CostFact summary={summary} />
      </dl>
    </div>
  </section>;
}
