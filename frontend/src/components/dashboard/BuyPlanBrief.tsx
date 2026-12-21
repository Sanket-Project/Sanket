import { ShoppingCart } from "@/components/ui/icons";
import clsx from 'clsx';
import { CardLink } from '@/components/dashboard/CardLink';
import { Card } from '@/components/ui/Card';
import type { PlanSummary } from '@/api/buyingSheet';
import { BUY_PLAN_HORIZON as HORIZON, useBuyPlan } from '@/hooks/useBuyPlan';

const n = (value: number) => value.toLocaleString();
const count = (value: number, one: string) => `${n(value)} ${value === 1 ? one : `${one}s`}`;

/** The same three parts as the Buying sheet's demand bar, in dashboard colours. They add up to the demand of every known size. */
const PARTS = [
  { key: 'from_stock', label: 'Covered by stock', swatch: 'bg-slate-300 dark:bg-slate-500' },
  { key: 'from_on_order', label: 'Already on order', swatch: 'bg-emerald-200 dark:bg-emerald-800' },
  { key: 'units_to_make', label: 'To make', swatch: 'bg-accent' },
] as const;

function DemandSplit({ summary }: { summary: PlanSummary }) {
  const total = PARTS.reduce((sum, part) => sum + summary[part.key], 0);
  if (!total) return null;
  return <div className="space-y-2 pt-3">
    <p className="text-xs text-content-muted">Demand over the next {HORIZON} days: <strong className="font-semibold tabular-nums text-content">{n(summary.demand)} units</strong></p>
    <div aria-hidden="true" className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-3">
      {PARTS.map(part => summary[part.key] > 0 && <span key={part.key} className={`${part.swatch} h-full min-w-[3px]`}
        style={{ flex: `${summary[part.key]} 1 0%` }} />)}
    </div>
    <ul aria-label="Where expected demand is covered from" className="space-y-1 text-xs text-content-muted">
      {PARTS.map(part => <li key={part.key} className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${part.swatch}`} />
        {part.label}{' '}
        <strong className="ml-auto font-semibold tabular-nums text-content">{n(summary[part.key])}</strong>
      </li>)}
    </ul>
  </div>;
}

function Body() {
  const plan = useBuyPlan();
  if (plan.isPending) return <p className="text-sm text-content-muted">Working out the buy plan…</p>;
  if (plan.isError) return <>
    <p className="text-base font-semibold text-content">Buy plan unavailable</p>
    <p className="text-xs text-content-muted">The buying sheet could not be loaded.</p>
  </>;
  const { state, reason, summary } = plan.data;
  if (state !== 'ready') return <>
    <p className="text-base font-semibold text-content">Buy plan not ready</p>
    {reason && <p className="text-xs text-content-muted">{reason}</p>}
  </>;
  if (!summary) return <p className="text-sm text-content-muted">See what to make by article, colour and size.</p>;
  return <><Headline summary={summary} /><DemandSplit summary={summary} /></>;
}

function Headline({ summary }: { summary: PlanSummary }) {
  const leftOut = summary.unknown_sizes > 0
    && <p className="text-xs text-content-muted">{count(summary.unknown_sizes, 'size')} could not be worked out</p>;
  if (summary.units_to_make > 0) return <>
    <p className="font-heading text-2xl font-semibold tracking-tight tabular-nums text-content">
      {n(summary.units_to_make)} units to make{' '}
      <span className="block text-sm font-normal tracking-normal text-content-muted">across {count(summary.articles_to_make, 'article')}</span>
    </p>
    {summary.sold_out_sizes > 0 && <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
      {count(summary.sold_out_sizes, 'size')} sold out and still selling</p>}
    {leftOut}
  </>;
  // Nothing known is not the same as nothing needed.
  if (summary.demand === 0 && summary.unknown_sizes > 0) return <p className="text-base font-semibold text-content">Units to make could not be worked out</p>;
  // Unknown sizes might still need units, so "covered" is only claimed when every size is known.
  if (summary.unknown_sizes > 0) return <><p className="text-base font-semibold text-content">Nothing to make for the sizes worked out</p>{leftOut}</>;
  return <p className="text-base font-semibold text-content">Stock and orders cover the next {HORIZON} days.</p>;
}

/** The dashboard's answer to "what should I buy?", matching the Buying sheet's own summary. */
export function BuyPlanBrief({ className, headingLevel = 2 }: { className?: string; headingLevel?: 2 | 3 }) {
  return <Card icon={<ShoppingCart size={17} aria-hidden="true" />} hue="teal" as="section" headingLevel={headingLevel} title="Buy plan" description={`What to make in the next ${HORIZON} days`} className={clsx('flex flex-col', className)}>
    <div className="space-y-1"><Body /></div>
    <CardLink to="/workspace/buying-sheet">Open buying sheet</CardLink>
  </Card>;
}
