import { Package, Calendar, Target } from "@/components/ui/icons";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { periodProjectionApi, type ProjectionRow } from "@/api/periodProjection";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { PageHeader } from "@/components/ui/PageHeader";
import { FilterBar } from "@/components/ui/FilterBar";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { MetricTile } from "@/components/ui/MetricTile";
import { Section } from "@/components/ui/Section";
import { Table, type Column } from "@/components/ui/Table";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";

const number = (n: number | null) => n == null ? "Unavailable" : n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const date = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const PAGE = 25;

export function AverageSalesProjection() {
  const tenant = useAuthStore(s => s.tenantId);
  const industry = useWorkspaceIndustry();
  const [horizon, setHorizon] = useState(12);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["average-sales", tenant, industry, horizon, search, offset],
    queryFn: () => periodProjectionApi.get({ horizon_weeks: horizon, search, offset, limit: PAGE }),
    retry: false,
  });
  const columns: Column<ProjectionRow>[] = [
    { key: "sku", header: "Product / SKU", priority: "primary", render: (row) => <>
      <p className="font-medium text-content">{row.product_name}</p>
      <p className="mt-0.5 font-mono text-xs text-content-muted">{row.sku_code}</p>
      <p className="mt-1 text-xs text-content-muted">{number(row.reported_units)} reported units / {row.days} days</p>
      {row.locations.length > 0 && <details className="mt-1">
        <summary className="focus-ring cursor-pointer rounded py-1 text-xs font-medium text-accent">Store estimates</summary>
        {row.locations.map(loc => <div key={loc.location} className="mt-2 border-l-2 border-line pl-3 text-xs text-content-muted">
          <p className="font-medium text-content">{loc.location}</p>
          <p className="mt-1">Units / week: {number(loc.weekly_units)} · Projected units: {number(loc.projected_units)}</p>
          <p className="mt-1">Stock: {number(loc.available_units)} · Est. cover days: {number(loc.estimated_cover_days)}</p>
        </div>)}
      </details>}
    </> },
    { key: "weekly", header: "Units / week", align: "right", sortValue: (r) => r.weekly_units, render: (r) => number(r.weekly_units) },
    { key: "projected", header: `${horizon}-week units`, align: "right", priority: "secondary", sortValue: (r) => r.projected_units, render: (r) => number(r.projected_units) },
    { key: "stock", header: "Stock", align: "right", sortValue: (r) => r.available_units, render: (r) => number(r.available_units) },
    { key: "cover", header: "Est. cover days", align: "right", sortValue: (r) => r.estimated_cover_days, render: (r) => number(r.estimated_cover_days) },
  ];

  return <div className="space-y-6">
    <PageHeader eyebrow="Forecasts · Report-based estimate" title="Average-sales projection"
      description="A constant daily rate from reported period sales. This estimate does not measure seasonal changes, recent trends, or demand hidden by stockouts." />
    <FilterBar label="Projection filters" filters={<>
      <Select label="Projection horizon" aria-label="Projection horizon" className="w-40" value={String(horizon)}
        onChange={e => { setHorizon(Number(e.target.value)); setOffset(0); }}
        options={[4, 8, 12, 26, 52].map(w => ({ value: String(w), label: `${w} weeks` }))} />
      <div className="min-w-48 flex-1"><Input type="search" label="Search projected SKUs" aria-label="Search projected SKUs" value={search}
        onChange={e => { setSearch(e.target.value); setOffset(0); }} placeholder="SKU code or product" /></div>
    </>} actions={<Button variant="secondary" onClick={() => void query.refetch()} loading={query.isFetching}>Refresh projection</Button>} />
    {query.isError && <p className="t-body">No zero-demand result has been inferred.</p>}
    <QueryBoundary query={query} loading={<LoadingState variant="table" rows={6} label="Loading projection" />} errorTitle="Projection could not be loaded" retryLabel="Retry projection">
      {(data) => <>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricTile icon={<Package size={16} aria-hidden="true" />} label="Projected units" provenance="estimated" value={number(data.projected_units)} hint="Eligible SKUs matching the current search" />
          <MetricTile icon={<Calendar size={16} aria-hidden="true" />} label="Projection window" provenance="estimated" value={<span className="text-lg">{date(data.projection_start)}–{date(data.projection_end)}</span>} />
          <MetricTile icon={<Target size={16} aria-hidden="true" />} label="Method" provenance="estimated" value={<span className="text-base font-medium">Average rate</span>} hint="Reported units ÷ source days × future days. Point estimate only." />
        </div>
        <Section title="Coverage and assumptions">
          <p className="t-card">{number(data.eligible_skus)} of {number(data.catalogue_skus)} catalogue SKUs have a usable reported average.</p>
          <p className="t-body mt-2">{number(data.missing_skus)} have no matching period sales; {number(data.unsupported_skus)} have unsupported, nonpositive or stale totals. These SKUs are excluded.</p>
          {data.source_periods.map(p => <p key={`${p.source}:${p.start}:${p.end}`} className="t-body mt-2">{p.source} · {date(p.start)}–{date(p.end)} · {p.days} days</p>)}
          {data.limitations.length > 0 && <ul className="t-body mt-3 list-disc space-y-1.5 pl-5">{data.limitations.map(line => <li key={line}>{line}</li>)}</ul>}
        </Section>
        <Section title="SKU estimates" description="Fractional units are planning averages. Stock cover pools locations; open store estimates for local coverage.">
          <Table caption="SKU estimates" mobile="cards" rowKey={(r) => r.sku_id} columns={columns} data={data.rows}
            empty="No eligible SKUs match this selection. Missing sales are not evidence of zero demand." />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-content-muted">
            <span>{data.filtered_skus ? `${offset + 1}–${Math.min(offset + PAGE, data.filtered_skus)} of ${number(data.filtered_skus)} eligible SKUs` : "No matching eligible SKUs"}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" aria-label="Previous projection page" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
              <Button variant="secondary" size="sm" aria-label="Next projection page" disabled={offset + PAGE >= data.filtered_skus || query.isFetching} onClick={() => setOffset(offset + PAGE)}>Next</Button>
            </div>
          </div>
        </Section>
      </>}
    </QueryBoundary>
  </div>;
}
