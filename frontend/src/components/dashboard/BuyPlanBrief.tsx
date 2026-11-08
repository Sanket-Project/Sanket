import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { buyingSheetApi } from '@/api/buyingSheet';
import { ArrowRight } from '@/components/ui/icons';
import { useWorkspaceIndustry } from '@/hooks/useWorkspaceIndustry';

const HORIZON = 45;
const n = (value: number) => value.toLocaleString();
const count = (value: number, one: string) => `${n(value)} ${value === 1 ? one : `${one}s`}`;

/** The Buying sheet's own query, so the dashboard and the sheet always show the same plan. */
export function useBuyPlan() {
  const industry = useWorkspaceIndustry();
  return useQuery({
    queryKey: ['buying-sheet', industry, HORIZON],
    queryFn: () => buyingSheetApi.get(HORIZON),
    retry: false,
  });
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
  if (summary.units_to_make > 0) return <>
    <p className="text-lg font-semibold tabular-nums text-content">
      {n(summary.units_to_make)} units to make{' '}
      <span className="text-sm font-normal text-content-muted">across {count(summary.articles_to_make, 'article')}</span>
    </p>
    {summary.sold_out_sizes > 0 && <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
      {count(summary.sold_out_sizes, 'size')} sold out and still selling</p>}
  </>;
  // Nothing known is not the same as nothing needed.
  if (summary.demand === 0 && summary.unknown_sizes > 0) return <p className="text-base font-semibold text-content">Units to make could not be worked out</p>;
  return <p className="text-base font-semibold text-content">Stock and orders cover the next {HORIZON} days.</p>;
}

/** One line on the dashboard that answers "what should I buy?" and opens the full sheet. */
export function BuyPlanBrief() {
  return <div role="group" aria-label="Buy plan"
    className="mt-4 flex flex-col gap-3 rounded-xl border border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <p className="text-xs font-medium text-content-muted">Buy plan · next {HORIZON} days</p>
      <div className="mt-0.5 space-y-0.5"><Body /></div>
    </div>
    <Link to="/workspace/buying-sheet"
      className="focus-ring inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border border-line bg-surface px-3 text-sm font-medium text-content transition-colors duration-fast ease-standard hover:bg-surface-2 sm:self-auto">
      Open buying sheet<ArrowRight size={14} aria-hidden="true" />
    </Link>
  </div>;
}
