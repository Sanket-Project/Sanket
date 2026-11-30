import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ArrowRight, BarChart2, MapPin, RefreshCw, Upload } from "@/components/ui/icons";
import { trendsApi, type CompanyTrends } from "@/api/trends";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Section } from "@/components/ui/Section";
import { MetricTile } from "@/components/ui/MetricTile";
import { DataTable } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { ALL_STATES, INDIA_STATE_DISTRICTS } from "@/utils/indiaRegions";
import type { IndustryCode } from "@/types/api";

// Kept available for other evidence-focused surfaces and its regression tests.
export { TrendScoreGauge } from "@/components/charts/TrendScoreGauge";

const count = (value: number | null) => value == null ? "—" : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(value);
const dateLabel = (value: string | null) => value ? format(parseISO(value), "d MMM yyyy") : "Not available";
const changeLabel = (value: number | null) => value == null ? "No comparison yet" : `${value > 0 ? "+" : ""}${value.toFixed(1).replace(/\.0$/, "")}%`;

function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setDebounced(value), 250); return () => clearTimeout(timer); }, [value]);
  return debounced;
}

function SalesChart({ series }: { series: CompanyTrends["sales"]["series"] }) {
  const max = Math.max(1, ...series.map((point) => point.units));
  const width = 640, height = 150, padding = 12;
  const start = Date.parse(series[0]?.date ?? ""), end = Date.parse(series.at(-1)?.date ?? "");
  const points = series.map((point) => `${padding + (Date.parse(point.date) - start) * (width - padding * 2) / Math.max(1, end - start)},${height - padding - point.units / max * (height - padding * 2)}`).join(" ");
  return <figure className="mt-6 rounded-2xl surface p-4">
    <figcaption className="mb-3 flex items-center justify-between gap-2 text-xs text-content-muted"><span>Uploaded sales · units by date</span><span>Peak {count(max)}</span></figcaption>
    <svg role="img" aria-label={`Sales history: ${series.length} dates, from ${dateLabel(series[0]?.date ?? null)} to ${dateLabel(series.at(-1)?.date ?? null)}`} viewBox={`0 0 ${width} ${height}`} className="h-36 w-full text-accent" preserveAspectRatio="none">
      <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="currentColor" opacity="0.15" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {series.length === 1 && <circle cx={padding} cy={height - padding - series[0].units / max * (height - padding * 2)} r="4" fill="currentColor" />}
    </svg>
    <div className="mt-2 flex justify-between text-xs text-content-subtle"><span>{dateLabel(series[0]?.date ?? null)}</span><span>{dateLabel(series.at(-1)?.date ?? null)}</span></div>
  </figure>;
}

function CompanySales({ data }: { data: CompanyTrends }) {
  const { sales, period } = data;
  return <Section title="Company sales" description="Actual units from your uploaded sales history." divider={false}>
    {sales.status !== "available" ? <div className="rounded-2xl border border-dashed border-line-strong bg-surface-2">
      <UnavailableState
        title={sales.status === "unmapped_geography" ? "Location mapping needed" : "No sales history for this selection"}
        reason={sales.status === "unmapped_geography" ? "Regional sales need an explicit state and district mapping on your locations. No geography is inferred from store names." : "Upload sales for your products and SKUs to compare units over time."}
        action={sales.status === "no_history" ? <Link to="/workspace/integrations" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-accent">Manage data imports <ArrowRight size={15} aria-hidden="true" /></Link> : undefined}
      />
    </div> : <>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        <MetricTile label={`Selected ${period.days} days · units`} provenance="recorded" value={sales.current_units == null ? null : count(sales.current_units)} unavailableReason="No sales recorded in this period" />
        <MetricTile label={`Previous ${period.days} days · units`} provenance="recorded" value={sales.previous_units == null ? null : count(sales.previous_units)} unavailableReason="No sales recorded in the prior period" />
        <MetricTile label="Change in sold units" provenance="recorded" value={sales.change_pct == null ? null : changeLabel(sales.change_pct)} hint="Against the preceding equal period." unavailableReason="A non-zero prior period is needed." />
      </div>
      <p className="mt-4 text-xs leading-relaxed text-content-subtle">{dateLabel(period.start)} – {dateLabel(period.end)} · Comparison window ends: {dateLabel(period.end)}. Latest sale in selection: {dateLabel(sales.as_of)}.</p>
      {sales.series.length > 0 && <SalesChart series={sales.series} />}
      {sales.leaders.length > 0 && <div className="mt-6">
        <DataTable data={sales.leaders} rowKey={(s) => s.sku_id} caption="Top SKUs by units sold" density="compact" mobile="cards" columns={[
          { key: "sku", header: "Product / SKU", rowHeader: true, priority: "primary", render: (s) => <span><span className="block font-medium text-content">{s.product_name}</span><span className="mt-1 block font-mono text-xs text-content-muted">{s.sku_code}</span></span> },
          { key: "units", header: "Units", align: "right", sortValue: (s) => s.current_units, render: (s) => count(s.current_units) },
          { key: "change", header: "Change", align: "right", sortValue: (s) => s.change_pct, render: (s) => changeLabel(s.change_pct) },
        ]} />
      </div>}
    </>}
  </Section>;
}

function ExternalInterest({ data, district, onRefresh, refreshing, canRefresh, notice }: { data: CompanyTrends; district: string; onRefresh: () => void; refreshing: boolean; canRefresh: boolean; notice: string }) {
  return <Section title="External market interest" description="Relative search interest matched to your catalogue. This index does not measure your sales or market growth.">
    {data.external.items.length === 0 ? <div className="rounded-2xl border border-dashed border-line-strong bg-surface-2">
      <UnavailableState
        title={district ? "No external data for this district" : "No matching external evidence yet"}
        reason={district ? "State and city results are kept at their reported level. A district score is shown only when the source reports it." : "External evidence appears here when a source matches your uploaded products or categories."}
      />
    </div> : <>
      <div className="space-y-3">{data.external.items.map((item) => <article key={item.id} className="rounded-xl border border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-4"><div className="min-w-0"><h3 className="break-words text-sm font-medium text-content">{item.term}</h3><p className="mt-1 break-words text-xs text-content-muted">Matches: {item.matched_products.join(", ")}</p></div><span className="shrink-0 whitespace-nowrap rounded-lg bg-surface-3 px-2.5 py-1.5 font-mono text-sm font-medium text-accent">{item.relative_interest == null ? "Index unavailable" : `${count(item.relative_interest)} / 100`}</span></div>
        <p className="mt-3 text-xs leading-relaxed text-content-subtle">{item.source.replace(/_/g, " ")} · {dateLabel(item.captured_at)} · {item.geography_level === "unknown" ? "Geography not reported" : `${item.geography_level[0].toUpperCase()}${item.geography_level.slice(1)}: ${item.district ?? item.city ?? item.state ?? item.region ?? "Not reported"}`}</p>
      </article>)}</div>
      <p className="mt-4 text-xs text-content-subtle">Latest matched evidence: {dateLabel(data.external.as_of)}. Missing signals are never replaced with estimates.</p>
    </>}
    <div className="mt-5 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" icon={<RefreshCw size={14} aria-hidden="true" />} loading={refreshing} disabled={!canRefresh} onClick={onRefresh}>Refresh market interest</Button>
        <p className="text-xs text-content-subtle">{data.external.as_of ? `Last updated ${dateLabel(data.external.as_of)}` : "Not refreshed yet"}</p>
      </div>
      {!canRefresh && <p className="mt-2 text-xs text-content-subtle">Owners and admins can refresh market interest.</p>}
      {notice && <p role="status" className="mt-3 text-xs leading-relaxed text-content-muted">{notice}</p>}
    </div>
  </Section>;
}

export const TrendAnalysisPage = () => {
  const industry = useWorkspaceIndustry();
  const tenantId = useAuthStore((session) => session.tenantId);
  return <CompanyTrendWorkspace key={`${tenantId}:${industry}`} industry={industry} tenantId={tenantId} />;
};

function CompanyTrendWorkspace({ industry, tenantId }: { industry: IndustryCode; tenantId: string | null }) {
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.role);
  const canRefresh = role === "owner" || role === "admin";
  const [tab, setTab] = useState<"company" | "regional">("company");
  const [days, setDays] = useState("28");
  const [productId, setProductId] = useState("");
  const [skuId, setSkuId] = useState("");
  const [productLabel, setProductLabel] = useState("All products");
  const [skuLabel, setSkuLabel] = useState("All SKUs");
  const [productSearch, setProductSearch] = useState("");
  const [skuSearch, setSkuSearch] = useState("");
  const [state, setState] = useState("");
  const [district, setDistrict] = useState("");
  const [refreshNotice, setRefreshNotice] = useState("");
  const [polling, setPolling] = useState(false);
  const asOfRef = useRef<string | null>(null);
  const [waitingFrom, setWaitingFrom] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!polling) return;
    const timer = setTimeout(() => setPolling(false), 120_000);
    return () => clearTimeout(timer);
  }, [polling]);
  const refreshMarket = useMutation({
    mutationFn: trendsApi.companyRefresh,
    onSuccess: (result) => {
      setRefreshNotice(result.status === "skipped" ? result.reason || "No catalogue terms are available to refresh." : result.status === "running" ? "Market refresh is already running. Saved evidence will update as results arrive." : "Market refresh queued. Saved evidence will update as results arrive.");
      setPolling(result.status !== "skipped");
      if (result.status !== "skipped") setWaitingFrom(asOfRef.current);
      void qc.invalidateQueries({ queryKey: ["trends", "company"] });
    },
    onError: () => setRefreshNotice("Market refresh could not be started. Your saved evidence remains available; try again."),
  });
  const productQuery = useDebounced(productSearch), skuQuery = useDebounced(skuSearch);
  const filters = { days: Number(days), product_id: productId || undefined, sku_id: skuId || undefined, state: tab === "regional" ? state || undefined : undefined, district: tab === "regional" ? district || undefined : undefined };
  const company = useQuery({ queryKey: ["trends", "company", tenantId, industry, filters], queryFn: () => trendsApi.company(filters), staleTime: 60_000, refetchInterval: polling ? 5_000 : false });
  asOfRef.current = company.data?.external.as_of ?? null;
  useEffect(() => {
    if (waitingFrom === undefined) return;
    const now = company.data?.external.as_of ?? null;
    if (now && now !== waitingFrom) {
      setWaitingFrom(undefined);
      setPolling(false);
      setRefreshNotice(`Market interest updated ${format(parseISO(now), "d MMM yyyy, HH:mm")}.`);
    } else if (!polling) {
      setWaitingFrom(undefined);
      setRefreshNotice("No new market data arrived. The market data service may be busy or not running; your saved evidence is unchanged.");
    }
  }, [company.data?.external.as_of, polling, waitingFrom]);
  const products = useQuery({ queryKey: ["trends", "catalogue", "product", tenantId, industry, productQuery], queryFn: () => trendsApi.catalogue({ kind: "product", q: productQuery, limit: 30 }), staleTime: 60_000 });
  const skus = useQuery({ queryKey: ["trends", "catalogue", "sku", tenantId, industry, skuQuery, productId], queryFn: () => trendsApi.catalogue({ kind: "sku", q: skuQuery, product_id: productId || undefined, limit: 30 }), staleTime: 60_000 });
  const productOptions = [{ value: "", label: "All products" }, ...(products.data?.items ?? []).map((item) => ({ value: item.id, label: item.label, description: item.category }))];
  const skuOptions = [{ value: "", label: "All SKUs" }, ...(skus.data?.items ?? []).map((item) => ({ value: item.id, label: item.label, description: item.product_name }))];

  return <div className="space-y-6" data-industry={industry}>
    <PageHeader eyebrow="Trends & insights" title="Understand demand for your products"
      description="See what your company is selling and which market signals match your catalogue."
      actions={<Button variant="secondary" size="sm" icon={<RefreshCw size={15} aria-hidden="true" />} loading={company.isFetching} onClick={() => { void company.refetch(); void products.refetch(); void skus.refetch(); }}>Refresh</Button>} />
    {/* Two views of the same filters, so a segmented control rather than tabs that swap panels. */}
    <SegmentedControl label="Trend views" value={tab} onChange={setTab} options={[
      { value: "company", label: <span className="inline-flex items-center gap-2"><BarChart2 size={15} aria-hidden="true" />Company trends</span> },
      { value: "regional", label: <span className="inline-flex items-center gap-2"><MapPin size={15} aria-hidden="true" />Regional insights</span> },
    ]} />
    <div role="group" aria-label="Trend filters" className="relative z-10 grid grid-cols-1 gap-4 rounded-2xl surface-glass p-4 sm:grid-cols-2 xl:grid-cols-3">
      <SearchableSelect label="Product" value={productId} selectedLabel={productLabel} options={productOptions} loading={products.isFetching} onSearch={setProductSearch} onChange={(value) => { setProductId(value); setProductLabel(productOptions.find((option) => option.value === value)?.label ?? "All products"); setSkuId(""); setSkuLabel("All SKUs"); }} />
      <SearchableSelect label="SKU" value={skuId} selectedLabel={skuLabel} options={skuOptions} loading={skus.isFetching} onSearch={setSkuSearch} onChange={(value) => { setSkuId(value); setSkuLabel(skuOptions.find((option) => option.value === value)?.label ?? "All SKUs"); }} />
      <SearchableSelect label="Period" value={days} options={[{ value: "28", label: "28-day window" }, { value: "56", label: "56-day window" }, { value: "84", label: "84-day window" }]} onChange={setDays} />
      {tab === "regional" && <>
        <SearchableSelect label="State" value={state} options={[{ value: "", label: "All states" }, ...ALL_STATES.map((name) => ({ value: name, label: name }))]} onChange={(value) => { setState(value); setDistrict(""); }} />
        <SearchableSelect label="District" value={district} disabled={!state} options={[{ value: "", label: "All districts" }, ...(INDIA_STATE_DISTRICTS[state] ?? []).map((name) => ({ value: name, label: name }))]} onChange={setDistrict} hint={!state ? "Choose a state first" : state === "Telangana" ? "All 33 Telangana districts" : "District reference is partial for this state"} />
      </>}
      {(products.isError || skus.isError) && <p role="status" className="text-sm text-amber-700 dark:text-amber-300 sm:col-span-2 xl:col-span-3">Catalogue options could not be loaded. Try Refresh.</p>}
    </div>
    {company.isLoading ? <LoadingState variant="card" label="Loading company trends" />
      : company.isError ? <div className="rounded-2xl surface-glass"><ErrorState title="Company trends could not be loaded" message="Your catalogue and sales evidence are currently unavailable." onRetry={() => void company.refetch()} /></div>
      : company.data && (company.data.catalogue.sku_count === 0
        ? <div className="rounded-2xl surface-glass"><EmptyState icon={<Upload size={22} aria-hidden="true" />} title="Start with your company catalogue" description="Add your products and SKUs, then upload sales to see trends for your business."
            action={<Link to="/workspace/products" className="btn-primary focus-ring inline-flex items-center gap-2">Add products and SKUs <ArrowRight size={16} aria-hidden="true" /></Link>} /></div>
        : <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-content-muted"><span>{count(company.data.catalogue.product_count)} products · {count(company.data.catalogue.sku_count)} SKUs in your catalogue</span>{tab === "regional" && <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true" />{district ? `${district}, ${state}` : state || "All regions"}</span>}</div>
          <CompanySales data={company.data} />
          <ExternalInterest data={company.data} district={tab === "regional" ? district : ""} onRefresh={() => refreshMarket.mutate()} refreshing={refreshMarket.isPending} canRefresh={canRefresh} notice={refreshNotice} />
        </>)}
  </div>;
}
