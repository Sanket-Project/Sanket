import { useDeferredValue, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import toast from "react-hot-toast";
import { decisionsApi } from "@/api/decisions";
import { exportApi } from "@/api/export";
import { forecastBoardApi, type BoardCard, type BoardFilter, type BoardGroup, type BoardParams, type BoardResponse, type BoardSource } from "@/api/forecastBoard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Clock, Download, Minus, Search, TrendingDown, TrendingUp } from "@/components/ui/icons";
import { ErrorState, LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage } from "@/utils/errors";
import { fmtDateTime, fmtNumber } from "@/utils/format";
import { SkuCard } from "./SkuCard";
import { WhyDialog } from "./WhyDialog";

const PAGE = 24;
const TILES: { key: BoardFilter; label: string }[] = [
  { key: "order", label: "Order now" }, { key: "move", label: "Move between warehouses" },
  { key: "excess", label: "Too much stock" }, { key: "needs_check", label: "Needs checking" },
];
const GROUPS: Record<Exclude<BoardGroup, "all">, { title: string; hint: string; icon: ReactNode }> = {
  good: { title: "Good", hint: "your fastest sellers", icon: <TrendingUp size={18} aria-hidden="true" className="text-emerald-600 dark:text-emerald-300" /> },
  mid: { title: "Mid", hint: "steady sellers", icon: <Minus size={18} aria-hidden="true" className="text-amber-600 dark:text-amber-300" /> },
  low: { title: "Low", hint: "your slowest sellers", icon: <TrendingDown size={18} aria-hidden="true" className="text-rose-600 dark:text-rose-300" /> },
  new: { title: "Too new to rank", hint: "under 4 weeks of sales", icon: <Clock size={18} aria-hidden="true" className="text-content-muted" /> },
};
const skus = (count: number) => `${fmtNumber(count)} ${count === 1 ? "SKU" : "SKUs"}`;

function rangeText(offset: number, total: number) {
  if (!total) return "No SKUs match.";
  if (offset >= total) return `No SKUs on this page (${skus(total)} in all)`;
  return `${fmtNumber(offset + 1)}–${fmtNumber(Math.min(offset + PAGE, total))} of ${skus(total)}`;
}

function Legend() {
  return <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-content-muted">
    <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-6 bg-[var(--chart-actual)]" />Past sales</span>
    <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="w-6 border-t-2 border-dashed border-[var(--chart-forecast)]" />Forecast</span>
    <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-3 w-6 rounded-sm bg-[var(--chart-forecast)] opacity-20" />Likely range</span>
  </div>;
}

function Grid({ cards, onWhy }: { cards: BoardCard[]; onWhy: (card: BoardCard) => void }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map((card) => <SkuCard key={card.sku_id} card={card} onWhy={onWhy} />)}</div>;
}

function GroupSection({ group, count, cards, onWhy }: { group: Exclude<BoardGroup, "all">; count: number; cards: BoardCard[]; onWhy: (card: BoardCard) => void }) {
  const meta = GROUPS[group];
  return <section aria-labelledby={`board-${group}`} className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {meta.icon}
      <h2 id={`board-${group}`} className="t-section">{meta.title}</h2>
      <span className="text-sm text-content-muted">{skus(count)}, {meta.hint}</span>
      {count > cards.length && <Link to={`?group=${group}`} className="focus-ring ml-auto rounded text-sm font-medium text-accent underline underline-offset-2">See all {fmtNumber(count)}</Link>}
    </div>
    {cards.length ? <Grid cards={cards} onWhy={onWhy} /> : <p className="t-body">No SKUs match.</p>}
  </section>;
}

function GroupPage({ group, params, onWhy }: { group: BoardGroup; params: BoardParams; onWhy: (card: BoardCard) => void }) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const [search, setSearch] = useSearchParams();
  const page = Math.max(0, Number(search.get("page") ?? 1) - 1);
  const query = useQuery({
    queryKey: ["forecast-board", "cards", tenant, industry, group, page, params],
    queryFn: () => forecastBoardApi.cards(group, page * PAGE, PAGE, params),
    retry: false, placeholderData: keepPreviousData,
  });
  const go = (next: number) => setSearch((current) => { const out = new URLSearchParams(current); out.set("page", String(next + 1)); return out; });
  const title = group === "all" ? "All SKUs" : GROUPS[group].title;
  return <section aria-label={title} className="space-y-3">
    <Link to="?" className="focus-ring rounded text-sm font-medium text-accent underline underline-offset-2">Back to all groups</Link>
    <h2 className="t-section">{title}</h2>
    <QueryBoundary query={query} loading={<LoadingState variant="card" label="Loading SKUs" />} errorTitle="These SKUs could not be loaded" retryLabel="Retry SKUs">
      {(data) => <>
        <Grid cards={data.cards} onWhy={onWhy} />
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-content-muted">
          <span>{rangeText(data.offset, data.total)}</span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => go(page - 1)}>Previous page</Button>
            <Button variant="secondary" size="sm" disabled={data.offset + PAGE >= data.total} onClick={() => go(page + 1)}>Next page</Button>
          </div>
        </div>
      </>}
    </QueryBoundary>
  </section>;
}

function AdviceBanner({ board, onUpdate, updating, onRefreshForecast }: {
  board: BoardResponse; onUpdate: () => void; updating: boolean; onRefreshForecast?: () => void;
}) {
  if (board.advice.current) return board.advice.updated_at ? <p className="text-xs text-content-muted">Advice updated {fmtDateTime(board.advice.updated_at)}</p> : null;
  // An old forecast cannot be fixed by re-running the advice: only a new forecast clears it.
  const tooOld = board.advice.forecast_too_old === true;
  return <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-content">
    <span>{board.advice.blocked_reason ?? "Stock has changed since this advice was made."}</span>
    {!tooOld ? <Button size="sm" variant="secondary" loading={updating} onClick={onUpdate}>Update advice</Button>
      : onRefreshForecast ? <Button size="sm" variant="secondary" onClick={onRefreshForecast}>Refresh forecast</Button>
      : <Link to="/workspace/forecasts" className="focus-ring rounded text-sm font-medium text-accent underline underline-offset-2">Go to Forecasts</Link>}
  </div>;
}

export function ForecastBoard({ source = "baseline", onRefreshForecast }: { source?: BoardSource; onRefreshForecast?: () => void } = {}) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  // A page number belongs to one set of results, so any new search or filter starts again at page 1.
  const backToFirstPage = () => {
    if (!params.has("page")) return;
    setParams((current) => { const out = new URLSearchParams(current); out.delete("page"); return out; }, { replace: true });
  };
  const [search, setSearch] = useState("");
  const [needsAction, setNeedsAction] = useState(false);
  const [filter, setFilter] = useState<BoardFilter | null>(null);
  const [selected, setSelected] = useState<BoardCard | null>(null);
  const term = useDeferredValue(search.trim());
  // React Router 7 applies the page reset as a transition. Deferring the
  // filters, like the search, lands them in that same render, so no request
  // ever pairs a new filter with the old page number.
  const appliedNeedsAction = useDeferredValue(needsAction);
  const appliedFilter = useDeferredValue(filter);
  const request: BoardParams = { source, search: term, needsAction: appliedNeedsAction, filter: appliedFilter };
  const query = useQuery({
    queryKey: ["forecast-board", "summary", tenant, industry, request],
    queryFn: () => forecastBoardApi.get(request),
    retry: false, placeholderData: keepPreviousData,
  });
  const update = useMutation({
    mutationFn: () => decisionsApi.refresh(),
    onSuccess: () => client.invalidateQueries({ queryKey: ["forecast-board"] }),
    onError: (error: unknown) => { toast.error(getErrorMessage(error, "Advice could not be updated")); },
  });
  const group = params.get("group") as BoardGroup | null;

  if (query.isError) return <ErrorState title="SKU board could not be loaded" retryLabel="Retry SKU board" onRetry={() => void query.refetch()} />;
  if (query.isLoading || !query.data) return <LoadingState variant="card" label="Loading SKU board" />;
  const board = query.data;
  if (board.state === "no_forecast" && source === "hybrid") return <UnavailableState title="No normal forecast yet" reason={board.reason ?? ""}
    action={<Link to="/workspace/forecasts" className="focus-ring rounded text-sm font-medium text-accent underline">Go to Forecasts</Link>} />;
  if (board.state === "no_forecast" || board.state === "no_hybrid_run") return null;
  if (board.state === "no_sales") return <UnavailableState title="No recent sales to rank" reason={board.reason ?? ""}
    action={<Link to="/workspace/integrations" className="focus-ring rounded text-sm font-medium text-accent underline">Go to Integrations</Link>} />;

  const all = board.groups.all;
  return <div className="space-y-5">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {TILES.map(({ key, label }) => <button key={key} type="button" aria-pressed={filter === key} aria-label={`${label} ${board.summary[key]}`}
        onClick={() => { setFilter(filter === key ? null : key); backToFirstPage(); }}
        className={`focus-ring rounded-xl border p-3 text-left transition-colors duration-fast ease-standard ${filter === key ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong"}`}>
        <span className="block text-xs text-content-muted">{label}</span>
        <span className="mt-0.5 block font-heading text-2xl font-semibold tabular-nums text-content">{fmtNumber(board.summary[key])}</span>
      </button>)}
    </div>
    <AdviceBanner board={board} onUpdate={() => update.mutate()} updating={update.isPending} onRefreshForecast={onRefreshForecast} />
    <div className="flex flex-wrap items-end gap-4">
      <div className="w-72 max-w-full"><Input type="search" label="Search SKUs" icon={<Search size={15} aria-hidden="true" />} value={search} onChange={(event) => { setSearch(event.target.value); if (event.target.value.trim() !== search.trim()) backToFirstPage(); }} placeholder="Product name or SKU" /></div>
      <label className="flex min-h-10 items-center gap-2 text-sm text-content"><input type="checkbox" checked={needsAction} onChange={(event) => { setNeedsAction(event.target.checked); backToFirstPage(); }} />Only SKUs that need action</label>
      <Button className="ml-auto" variant="secondary" size="sm" icon={<Download size={14} aria-hidden="true" />} onClick={() => void exportApi.forecastBoardXlsx(industry).catch(() => toast.error("Export failed"))}>Download list</Button>
    </div>
    <Legend />
    {group ? <GroupPage group={group} params={request} onWhy={setSelected} />
      : board.state === "few_skus" ? <section aria-labelledby="board-all" className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="board-all" className="t-section">Not enough SKUs to compare yet</h2>
            {(all?.count ?? 0) > (all?.cards.length ?? 0) && <Link to="?group=all" className="focus-ring ml-auto rounded text-sm font-medium text-accent underline underline-offset-2">See all {fmtNumber(all?.count ?? 0)}</Link>}
          </div>
          <Grid cards={all?.cards ?? []} onWhy={setSelected} />
        </section>
      : (["good", "mid", "low", "new"] as const).map((key) => {
          const block = board.groups[key];
          if (!block || (key === "new" && !block.count)) return null;
          return <GroupSection key={key} group={key} count={block.count} cards={block.cards} onWhy={setSelected} />;
        })}
    {board.hidden_no_stock_no_sales > 0 && <p className="text-xs text-content-muted">{skus(board.hidden_no_stock_no_sales)} have no stock and no recent sales, so they aren't shown.</p>}
    <WhyDialog card={selected} source={source} onClose={() => setSelected(null)} />
  </div>;
}
