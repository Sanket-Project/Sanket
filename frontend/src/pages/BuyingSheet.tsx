import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { buyingSheetApi, type BuyingSheet, type Horizon, type StyleBlock } from '@/api/buyingSheet';
import { BUY_PLAN_HORIZON } from '@/hooks/useBuyPlan';
import { exportApi } from '@/api/export';
import { BuyFirst } from '@/components/buying/BuyFirst';
import { soldOutSizes, type SoldOutSize } from '@/components/buying/soldOut';
import { HorizonToggle } from '@/components/buying/HorizonToggle';
import { InProductionTable } from '@/components/buying/InProductionTable';
import { LockDialog, type LockTarget } from '@/components/buying/LockDialog';
import { MatrixTable } from '@/components/buying/MatrixTable';
import { lockKey } from '@/components/buying/matrixColumns';
import { PlanSummaryPanel } from '@/components/buying/PlanSummary';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { FilterBar } from '@/components/ui/FilterBar';
import { Tabs } from '@/components/ui/Tabs';
import { QueryBoundary, UnavailableState } from '@/components/ui/StateViews';
import { Download, Lock } from '@/components/ui/icons';
import { useWorkspaceIndustry } from '@/hooks/useWorkspaceIndustry';
import { getErrorMessage } from '@/utils/errors';

type TabName = 'winning' | 'moderate' | 'production' | 'slow';
const tabNames: TabName[] = ['winning', 'moderate', 'production', 'slow'];

/** Where to fix each "not ready" reason: [route, link text]. */
const UNREADY_LINKS: Record<Exclude<BuyingSheet['state'], 'ready'>, [string, string]> = {
  no_forecast: ['/workspace/forecasts', 'Go to Forecasts'],
  no_sales: ['/workspace/integrations', 'Go to Integrations'],
  no_styles: ['/workspace/products/organize', 'Organize items'],
};

export function BuyingSheetPage() {
  const industry = useWorkspaceIndustry();
  const [horizon, setHorizon] = useState<Horizon>(BUY_PLAN_HORIZON);
  const query = useQuery({ queryKey: ['buying-sheet', industry, horizon], queryFn: () => buyingSheetApi.get(horizon),
    placeholderData: keepPreviousData });
  return <QueryBoundary query={query} errorTitle="Buying sheet could not be loaded" retryLabel="Retry buying sheet">
    {sheet => <SheetContent sheet={sheet} industry={industry} horizon={horizon} onHorizon={setHorizon} loading={query.isPlaceholderData} />}
  </QueryBoundary>;
}

const hasBroken = (style: StyleBlock) => style.colours.some(colour => Object.values(colour.cells).some(cell => cell.broken));

const unknownSizes = (sheet: BuyingSheet) => [...sheet.winning, ...sheet.moderate]
  .flatMap(style => style.colours.flatMap(colour => Object.values(colour.cells))).filter(cell => cell.status !== 'ok').length;

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** One line that says how the table is worked out and what its flags mean. Slow-Moving has no Net row, so no formula. */
function TableKey({ planning }: { planning: boolean }) {
  return <div role="note" aria-label="How to read the table" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-content-subtle">
    {planning && <span><strong className="font-semibold text-content">Net to Produce</strong> = Forecast − Current stock − On order, worked out for each size and never below zero</span>}
    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="rp-broken-red">0</span>Sold out, still selling</span>
    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="rp-broken-amber">4</span>Under 7 days of stock left</span>
    <span>All figures are units across the whole company. Partial totals include known values only.</span>
  </div>;
}

interface ContentProps { sheet: BuyingSheet; industry: string; horizon: Horizon; onHorizon: (horizon: Horizon) => void; loading: boolean }

function SheetContent({ sheet, industry, horizon, onHorizon, loading }: ContentProps) {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') as TabName | null;
  const selected: TabName = raw && tabNames.includes(raw) ? raw : 'winning';
  const [search, setSearch] = useState('');
  const [hasOrders, setHasOrders] = useState(false);
  const [push, setPush] = useState(false);
  const [brokenOnly, setBrokenOnly] = useState(false);
  // One article opened from Buy first. Matched by id: a code search can also match look-alike codes.
  const [focusId, setFocusId] = useState<string | null>(null);
  const [jump, setJump] = useState(0);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [targets, setTargets] = useState<LockTarget[]>([]);
  const [downloading, setDownloading] = useState<'xlsx' | 'csv' | null>(null);

  const skipped = unknownSizes(sheet);
  const soldOut = sheet.state === 'ready' ? soldOutSizes(sheet.winning, sheet.moderate) : [];
  const selectTab = (tab: TabName) => {
    setChosen(new Set());
    setParams(current => { const next = new URLSearchParams(current); next.set('tab', tab); return next; });
  };
  // After the table re-renders, bring it into view and move focus there, so keyboard and screen-reader users follow.
  useEffect(() => {
    if (!jump) return;
    document.getElementById('buying-sheet-table')?.scrollIntoView?.({ block: 'start' });
    document.querySelector<HTMLElement>('[aria-label="Variant replenishment table"]')?.focus({ preventScroll: true });
  }, [jump]);
  // Hidden filters would hide the very article that was asked for.
  const showSize = (item: SoldOutSize) => {
    setSearch(''); setHasOrders(false); setPush(false); setBrokenOnly(false);
    setFocusId(item.style.product_id);
    selectTab(item.tier);
    setJump(count => count + 1);
  };
  const showSoldOut = () => {
    const tiers = new Set(soldOut.map(item => item.tier));
    setSearch(''); setHasOrders(false); setPush(false); setBrokenOnly(true); setFocusId(null);
    if (!(selected === 'winning' || selected === 'moderate') || !tiers.has(selected)) selectTab(tiers.has('winning') ? 'winning' : 'moderate');
    setJump(count => count + 1);
  };
  const refresh = () => void client.invalidateQueries({ queryKey: ['buying-sheet'] });
  const download = async (kind: 'xlsx' | 'csv') => {
    setDownloading(kind);
    try {
      await (kind === 'xlsx' ? exportApi.procurementXlsx : exportApi.procurementCsv)(industry, sheet.horizon);
      if (skipped > 0) toast(`${skipped} sizes could not be calculated and are not in this file.`);
    }
    catch (error) { toast.error(getErrorMessage(error)); }
    finally { setDownloading(null); }
  };
  const toggle = (key: string) => setChosen(current => {
    const next = new Set(current);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const planning = selected === 'winning' || selected === 'moderate';
  const term = search.trim().toLowerCase();
  const matches = (name: string, code: string | null) => `${name} ${code ?? ''}`.toLowerCase().includes(term);
  const groups: Record<'winning' | 'moderate' | 'slow', StyleBlock[]> = { winning: sheet.winning, moderate: sheet.moderate, slow: sheet.slow_moving };
  const focused = planning && focusId ? groups[selected].find(style => style.product_id === focusId) : undefined;
  const visible = selected === 'production' ? [] : groups[selected].filter(style => (!focused || style === focused) && matches(style.name, style.style_code) &&
    (!planning || !hasOrders || style.totals.to_order > 0 || style.totals.partial_metrics.includes('to_order')) &&
    (selected !== 'moderate' || !push || style.push) && (!planning || !brokenOnly || hasBroken(style)));
  const locks = sheet.in_production.filter(lock => matches(lock.name, lock.style_code));
  const bulkTargets = planning ? visible.flatMap(style => style.colours
    .filter(colour => chosen.has(lockKey(style.product_id, colour.colour)))
    .map(colour => ({ product_id: style.product_id, colour: colour.colour, label: `${style.name} — ${colour.colour}` }))) : [];

  const content = <div className="space-y-3">
    <FilterBar label="Buying sheet filters" filters={<>
      <input type="search" aria-label="Search styles" placeholder="Search SKU or article" value={search}
        onChange={event => { setSearch(event.target.value); setFocusId(null); }}
        className="focus-ring h-10 min-w-0 rounded-lg border border-line bg-surface px-3 text-sm text-content" />
      {planning && <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={brokenOnly} onChange={event => setBrokenOnly(event.target.checked)} />Broken sizes only</label>}
      {planning && <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={hasOrders} onChange={event => setHasOrders(event.target.checked)} />Has orders</label>}
      {selected === 'moderate' && <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={push} onChange={event => setPush(event.target.checked)} />Push</label>}
    </>} />
    {focused && <div role="status" aria-label="Table focus" className="rp-bulk">
      <span>Showing {focused.name} only</span>
      <Button size="sm" variant="secondary" onClick={() => setFocusId(null)}>Show all articles</Button>
    </div>}
    {bulkTargets.length > 0 && <div className="rp-bulk" role="status">
      <span>{bulkTargets.length} selected</span>
      <Button size="sm" disabled={loading} icon={<Lock size={14} aria-hidden="true" />} onClick={() => setTargets(bulkTargets)}>Lock {bulkTargets.length} for production</Button>
    </div>}
    {selected === 'production'
      ? locks.length ? <InProductionTable locks={locks} onReleased={refresh} /> : <UnavailableState title="Nothing in production" reason="Locked articles appear here until they are unlocked or received." />
      : visible.length ? <div aria-busy={loading} className={loading ? 'opacity-60' : undefined}><MatrixTable styles={visible} horizon={sheet.horizon} mode={planning ? 'plan' : 'slow'} selected={chosen} onToggle={toggle}
          onLock={(style, colour) => { if (!loading) setTargets([{ product_id: style.product_id, colour, label: `${style.name} — ${colour}` }]); }} /></div>
      : <UnavailableState title="No matching styles" reason="Try another search or clear the filters." />}
  </div>;

  return <div className="replenish min-w-0 space-y-4">
    {sheet.sample_data && <p role="status" className="rp-sample">Sample data: fictional articles for demonstration.</p>}
    <PageHeader title="Buying sheet" description="What to produce today, by article, color and size"
      actions={<>
        <Button variant="secondary" onClick={() => void download('csv')} loading={downloading === 'csv'} disabled={sheet.state !== 'ready' || loading}>CSV</Button>
        <Button onClick={() => void download('xlsx')} loading={downloading === 'xlsx'} disabled={sheet.state !== 'ready' || loading}
          icon={<Download size={16} aria-hidden="true" />}>Export Daily Procurement Sheet (.xlsx)</Button>
      </>} />
    <p className="-mt-2 text-xs text-content-subtle">
      {sheet.forecast_completed_at ? `Forecast updated ${when(sheet.forecast_completed_at)}` : 'Forecast not available'} · Sheet worked out {when(sheet.generated_at)}
    </p>
    {sheet.state === 'ready' && sheet.summary
      ? <PlanSummaryPanel summary={sheet.summary} horizon={horizon} planHorizon={sheet.horizon} loading={loading}
          onHorizon={onHorizon} onShowSoldOut={showSoldOut} />
      : <div className="flex justify-end"><HorizonToggle value={horizon} onChange={onHorizon} /></div>}
    {sheet.state !== 'ready' ? <UnavailableState title="Buying sheet is not ready" reason={sheet.reason}
      action={<Link className="focus-ring rounded text-sm text-accent underline" to={UNREADY_LINKS[sheet.state][0]}>
        {UNREADY_LINKS[sheet.state][1]}</Link>} /> : <>
      {skipped > 0 && (!sheet.summary || sheet.summary.demand === 0) && <p role="status" className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
        {skipped} sizes could not be calculated. They show the reason here and are left out of the export, so they are not “nothing to buy”.</p>}
      {sheet.coverage.forecast_skus < sheet.coverage.sheet_skus && <p role="status" className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
        Forecast covers {sheet.coverage.forecast_skus} of {sheet.coverage.sheet_skus} SKUs on this sheet</p>}
      {sheet.coverage.missing_variant > sheet.coverage.sheet_skus * .2 && <p role="status" className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
        {sheet.coverage.missing_variant} SKUs lack size or colour. Their units are included under “Not specified”.</p>}
      {sheet.summary && <BuyFirst items={soldOut} onShow={showSize} onShowAll={showSoldOut} />}
      <div id="buying-sheet-table" className="scroll-mt-4 space-y-3">
      {selected !== 'production' && <TableKey planning={selected === 'winning' || selected === 'moderate'} />}
      <Tabs label="Style groups" value={selected} onChange={tab => { setFocusId(null); selectTab(tab as TabName); }}
        tabs={[{ value: 'winning', label: `Winning (${sheet.winning.length})`, content },
          { value: 'moderate', label: `Moderate (${sheet.moderate.length})`, content },
          { value: 'production', label: `In Production (${sheet.in_production.length})`, content },
          { value: 'slow', label: `Slow-Moving (${sheet.slow_moving.length})`, content }]} />
      </div>
    </>}
    {sheet.state !== 'ready' && sheet.in_production.length > 0 && <section className="space-y-2">
      <h2 className="t-card">In Production ({sheet.in_production.length})</h2>
      <InProductionTable locks={sheet.in_production} onReleased={refresh} />
    </section>}
    <LockDialog key={targets.length} targets={targets} horizon={sheet.horizon} onClose={() => setTargets([])}
      onLocked={() => { setTargets([]); setChosen(new Set()); refresh(); }} />
  </div>;
}
