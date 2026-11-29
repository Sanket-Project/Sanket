import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Warehouse, Upload, RefreshCw, Search, ChevronDown, ChevronRight, Trash2 } from "@/components/ui/icons";
import { format, parseISO } from "date-fns";
import toast from "react-hot-toast";
import clsx from "clsx";

import { inventoryApi, validateInventoryRows, downloadInventoryTemplate } from "@/api/inventory";
import type { InventoryLevel, InventorySort, InventoryUpsertItem, LocationCoverage, SkuCoverage } from "@/api/inventory";
import { exportApi } from "@/api/export";
import { skusApi } from "@/api/skus";
import { parseFile } from "@/utils/csvImport";
import type { ParsedRow } from "@/utils/csvImport";
import { ImportModal } from "@/components/ui/ImportModal";
import type { ImportResult } from "@/components/ui/ImportModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { FilterBar } from "@/components/ui/FilterBar";
import { MetricTile } from "@/components/ui/MetricTile";
import { DataTable, type Column } from "@/components/ui/Table";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { invalidatePlanningData } from "@/api/planningKeys";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage } from "@/utils/errors";
import { WarehouseCards } from "@/components/inventory/WarehouseCards";
import { pickColumns, stockCell } from "@/components/inventory/warehouseColumns";
import { pluralNoun } from "@/components/sales/WarehouseSelector";

const PAGE_SIZE = 25;
const REQUIRED_COLUMNS = ["sku_code", "on_hand_units"] as const;
const OPTIONAL_COLUMNS = ["inbound_units", "reserved_units", "location"] as const;
const fmt = (n: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n);
type Attention = "all" | "needs" | "excess" | "unknown";
const STATUS_TONE: Record<string, string> = {
  critical: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  low: "bg-amber-500/10 text-amber-800 dark:text-amber-200",
  excess: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  healthy: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  unknown: "bg-surface-2 text-content-muted",
};

type Noun = "warehouse" | "store" | "location";
const words = (noun: Noun) => ({ one: noun, many: pluralNoun(noun), One: noun.charAt(0).toUpperCase() + noun.slice(1) });
const CELL_TONE = { low: "text-rose-700 dark:text-rose-300", excess: "text-sky-700 dark:text-sky-300", normal: "text-content-muted", muted: "text-content-muted" };

/** Mirrors backend/app/services/stock_attention.location_attention so row labels agree with the Attention filter. */
function storeStatus(cov: LocationCoverage | undefined) {
  if (cov?.status === "healthy" && cov.location_demand?.weekly_units === 0) return "healthy";
  if (cov?.cover_days == null || cov.status == null) return "unknown";
  return cov.status;
}

function StoreDetail({ level, name, cov, sku, recommendation, word }: { level: InventoryLevel; name: string; cov: LocationCoverage | undefined; sku: SkuCoverage | undefined; recommendation: string | undefined; word: ReturnType<typeof words> }) {
  const status = storeStatus(cov);
  const labels = { critical: "Needs stock soon", low: "Running low", healthy: "Enough stock", excess: "Overstock", unknown: "Missing data" };
  const sourceNames: Record<string, string> = { csv: "CSV import", upload: "File upload", manual: "Manual entry", api: "API push", fallback: "Estimate", synthetic_test: "Test fixture" };
  return <section className="rounded-xl border border-line bg-surface p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold text-content">{name}</h3>
      <span className={clsx("whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", STATUS_TONE[status])}>{labels[status]}</span>
    </div>
    <p className="mt-1 text-xs text-content-muted">{sourceNames[level.source] ?? `${level.source} sync`} · {level.as_of ? `as of ${format(parseISO(level.as_of), "d MMM yyyy")}` : "No observation date"}</p>
    <dl className="my-4 grid grid-cols-3 gap-3 text-sm">
      <div><dt className="text-xs text-content-muted">Available</dt><dd className="mt-1 font-mono font-semibold">{fmt(level.available_units)}</dd></div>
      <div><dt className="text-xs text-content-muted">Arriving</dt><dd className="mt-1 font-mono font-semibold">{fmt(level.inbound_units)}</dd></div>
      <div><dt className="text-xs text-content-muted">Reserved</dt><dd className="mt-1 font-mono font-semibold">{fmt(level.reserved_units)}</dd></div>
    </dl>
    <p className="text-sm font-medium">{cov?.cover_days != null ? cov.demand_basis === "period_average" ? `Estimated stock cover: ${cov.cover_days} days` : `Stock lasts ${cov.cover_days} days` : status === "healthy" && cov?.location_demand?.weekly_units === 0 ? "No sales expected in this forecast window" : `${word.One} cover unknown`}</p>
    <p className="mt-1 text-xs text-content-muted">{cov?.reason || `Add sales tagged to this ${word.one} to calculate its cover.`}</p>
    {cov?.degraded && <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">Location split incomplete: {cov.unassigned_share == null ? "Unknown share" : `${Math.round(cov.unassigned_share * 100)}% of sales`} has no location.</p>}
    <div className="mt-3 border-t border-line pt-3 text-sm font-medium text-accent">
      {recommendation ? <Link to="/workspace/decisions">{recommendation}</Link>
        : cov?.open_transfer ? <Link to="/workspace/decisions">Review transfer of {cov.open_transfer.units} to {cov.open_transfer.destination}</Link>
        : cov?.next_action ? <p>{cov.next_action}</p>
        : status === "critical" || status === "low" ? <Link to="/workspace/decisions">Review shortage</Link>
        : status === "excess" ? <p>Review excess stock and incoming orders</p>
        : status === "unknown" ? <p>Review sales and stock data</p>
        : <p>Keep monitoring</p>}
    </div>
    {sku && <details className="mt-3 text-xs text-content-muted"><summary className="cursor-pointer">How this is calculated</summary>
      <p className="mt-2">{cov?.demand_basis === "forecast" ? `Based on this ${word.one}’s forecast.` : cov?.demand_basis === "trailing_actuals" ? `Based on this ${word.one}’s uploaded sales.` : cov?.demand_basis === "period_average" ? `Based on this ${word.one}’s reported period average. Assumes an unchanged daily selling rate; confirm stock date and lead time before ordering.` : `A ${word.one} demand estimate is not available.`} Replenishment time: {sku.lead_time_days} days{sku.lead_time_assumed ? " (assumed)" : ""}.</p>
      {sku.sku_wide.cover_days != null && <p className="mt-1">All-{word.one} pooled cover: {sku.sku_wide.cover_days} days. This does not describe this {word.one}’s cover.</p>}
    </details>}
  </section>;
}

export const InventoryPage = () => {
  const tenantId = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  return <InventoryWorkspace key={`${tenantId}:${industry}`} />;
};

const InventoryWorkspace = () => {
  const industry = useWorkspaceIndustry();
  const tenantId = useAuthStore((state) => state.tenantId);
  const qc = useQueryClient();
  const [importOpen, setImportOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [offset, setOffset] = useState(0);
  const [attention, setAttention] = useState<Attention>("all");
  const [sort, setSort] = useState<InventorySort>("sku");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [skuCodeToId, setSkuCodeToId] = useState<Record<string, string>>({});
  const [selectedSkuIds, setSelectedSkuIds] = useState<Set<string>>(new Set());
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);

  const deleteAllMutation = useMutation({
    mutationFn: () => inventoryApi.deleteAll(),
    onSuccess: (res) => {
      toast.success(`Cleared all ${res.deleted} stock positions`);
      setSelectedSkuIds(new Set());
      setConfirmDeleteAll(false);
      void refresh();
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Failed to clear stock"));
      setConfirmDeleteAll(false);
    },
  });

  const deleteSelectedMutation = useMutation({
    mutationFn: () => inventoryApi.deleteMany(Array.from(selectedSkuIds)),
    onSuccess: (res) => {
      toast.success(`Deleted ${res.deleted} stock position${res.deleted !== 1 ? "s" : ""}`);
      setSelectedSkuIds(new Set());
      setConfirmDeleteSelected(false);
      void refresh();
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Failed to delete selected stock"));
      setConfirmDeleteSelected(false);
    },
  });

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ["inventory-levels", "overview", tenantId, industry, search, location, attention, sort, offset],
    queryFn: () => inventoryApi.overview({ offset, limit: PAGE_SIZE, search, location, attention, sort }), staleTime: 60_000,
    placeholderData: (previous, query) => query?.queryKey[2] === tenantId && query.queryKey[3] === industry ? previous : undefined,
  });
  const warehouses = useQuery({
    queryKey: ["inventory-levels", "warehouses", tenantId, industry],
    queryFn: () => inventoryApi.warehouses(), staleTime: 60_000, retry: false,
  });
  const places = warehouses.data?.warehouses ?? [];
  const word = words(data?.location_noun ?? "store");
  const placeOf = (raw: string) => places.find((place) => place.raw_names.includes(raw));
  const nameOf = (raw: string) => placeOf(raw)?.name ?? raw;
  // The filter matches every spelling, so one option per warehouse, valued as its card is, is enough.
  const locationOptions = [...new Set((data?.locations ?? []).map((raw) => placeOf(raw)?.raw_names[0] ?? raw))]
    .map((raw) => ({ value: raw, label: nameOf(raw) }));
  const coverage = useMemo(() => new Map((data?.coverage.skus ?? []).map((s) => [s.sku_id, s])), [data?.coverage.skus]);
  const rows = useMemo(() => (data?.skus ?? []).map((sku) => {
    const levels = data?.levels.filter((level) => level.sku_id === sku.sku_id) ?? [];
    const cov = coverage.get(sku.sku_id);
    const states = levels.map((level) => storeStatus(cov?.locations.find((c) => c.location === level.location)));
    return { ...sku, levels, cov, needs: states.filter((s) => s === "critical" || s === "low").length,
      excess: states.filter((s) => s === "excess").length, unknown: states.filter((s) => s === "unknown").length };
  }), [data?.skus, data?.levels, coverage]);
  const isTrulyEmpty = !isError && data?.total_skus === 0 && !search && !location;
  const assumed = [...new Set(rows.filter((r) => r.cov?.lead_time_assumed).map((r) => r.cov!.lead_time_days))];
  const refresh = () => invalidatePlanningData(qc);
  const toggle = (id: string) => setExpanded((prior) => { const next = new Set(prior); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const handleParse = async (file: File) => {
    const parsed = await parseFile(file);
    // Read catalogue pages only during import, stopping once this file is resolved.
    const needed = new Set(parsed.rows.map((row) => row.sku_code?.trim()).filter(Boolean));
    const map: Record<string, string> = {};
    for (let start = 0; ; start += 200) {
      const page = await skusApi.list({ limit: 200, offset: start, active_only: false });
      for (const sku of page) if (needed.has(sku.sku_code)) map[sku.sku_code] = sku.id;
      if (page.length < 200 || Object.keys(map).length === needed.size) break;
    }
    setSkuCodeToId(map);
    return { parsed, validation: validateInventoryRows(parsed.rows, map) };
  };
  const handleImport = async (rowsToImport: ParsedRow[], onProgress: (done: number, total: number) => void): Promise<ImportResult> => {
    let created = 0; let failed = 0;
    const errors: ImportResult["errors"] = [];
    for (let i = 0; i < rowsToImport.length; i += 100) {
      const batch = rowsToImport.slice(i, i + 100);
      const items: InventoryUpsertItem[] = batch.map((row) => ({ sku_id: skuCodeToId[row.sku_code.trim()], on_hand_units: Number(row.on_hand_units), inbound_units: Number(row.inbound_units || 0), reserved_units: Number(row.reserved_units || 0), location: row.location?.trim() || "default", source: "csv" }));
      try { created += (await inventoryApi.upsert(items)).upserted; }
      catch (error) { failed += batch.length; errors.push({ row: {}, reason: String(error) }); }
      onProgress(Math.min(i + 100, rowsToImport.length), rowsToImport.length);
    }
    await refresh();
    return { created, skipped: 0, failed, errors };
  };
  const columns: Column<(typeof rows)[number]>[] = [
    { key: "sku", header: "Product / SKU", rowHeader: true, priority: "primary", render: (row) => {
        const names = <span><span className="block font-medium text-content">{row.product_name}</span><span className="mt-1 block font-mono text-xs text-content-muted">{row.sku_code}</span></span>;
        if (location) return names;
        const open = expanded.has(row.sku_id);
        return <button type="button" aria-expanded={open} aria-controls={`stores-${row.sku_id}`} aria-label={`${open ? "Hide" : "Show"} ${word.many} for ${row.sku_code}`} onClick={() => toggle(row.sku_id)} className="focus-ring flex items-center gap-2 rounded text-left">{open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}{names}</button>;
      } },
    { key: "available", header: "Available", align: "right", render: (row) => <span className="font-mono">{fmt(row.levels.reduce((sum, l) => sum + l.available_units, 0))}</span> },
    { key: "arriving", header: "Arriving", align: "right", render: (row) => <span className="font-mono">{fmt(row.levels.reduce((sum, l) => sum + l.inbound_units, 0))}</span> },
    { key: "attention", header: `${word.One} attention`, render: (row) => <div className="space-y-1 text-xs">
        {row.needs > 0 && <p className="font-medium text-rose-700 dark:text-rose-300">{row.needs} {row.needs === 1 ? `${word.one} needs` : `${word.many} need`} stock</p>}
        {row.excess > 0 && <p className="text-sky-700 dark:text-sky-300">{row.excess} {row.excess === 1 ? `${word.one} has` : `${word.many} have`} overstock</p>}
        {row.unknown > 0 && <p className="text-content-muted">{row.unknown} {row.unknown === 1 ? `${word.one} needs` : `${word.many} need`} data</p>}
        {!row.needs && !row.excess && !row.unknown && <p className="text-emerald-700 dark:text-emerald-300">Enough stock at {row.levels.length} {row.levels.length === 1 ? word.one : word.many}</p>}
      </div> },
  ];
  const { shown, other } = pickColumns(places);
  const byWarehouse = places.length >= 2 && !location;
  const cell = (row: (typeof rows)[number], codes: string[]) => {
    const value = stockCell(row.levels, row.cov?.locations ?? [], codes);
    return <span className="font-mono">{value.units == null ? "—" : fmt(value.units)}{value.label && <span className={clsx("block font-sans text-xs", CELL_TONE[value.tone])}>{value.label}</span>}</span>;
  };
  const tableColumns: Column<(typeof rows)[number]>[] = byWarehouse ? [
    columns[0],
    ...shown.map((place): Column<(typeof rows)[number]> => ({ key: `w-${place.code}`, header: place.name, align: "right", render: (row) => cell(row, [place.code]) })),
    ...(other.length ? [{ key: "other", header: "Other", align: "right" as const, render: (row: (typeof rows)[number]) => cell(row, other.map((place) => place.code)) }] : []),
    { key: "total", header: "Total", align: "right", render: (row) => <span className="font-mono">{fmt(row.levels.reduce((sum, level) => sum + level.available_units, 0))}</span> },
  ] : columns;
  // Server-paginated: ordering stays with the "Sort inventory" select, not column headers.
  const activeFilters = (search ? 1 : 0) + (location ? 1 : 0) + (attention !== "all" ? 1 : 0);
  const clearFilters = () => { setSearch(""); setLocation(""); setAttention("all"); setOffset(0); };

  const counted = (label: string, n: number | undefined) => (n === undefined ? label : `${label} (${fmt(n)})`);
  const attentionOptions: { value: Attention; label: string }[] = [
    { value: "all", label: "All" },
    { value: "needs", label: counted("Needs stock", data?.attention_counts?.needs) },
    { value: "excess", label: counted("Overstock", data?.attention_counts?.excess) },
    { value: "unknown", label: counted("Missing data", data?.attention_counts?.unknown) },
  ];

  if (isLoading) return <LoadingState variant="table" label="Loading stock" />;
  return <div className="space-y-6">
    <PageHeader eyebrow={<><Warehouse size={14} aria-hidden="true" /> Stock overview</>} title="Inventory"
      description={`See what you have, where it is, and which ${word.many} need attention.`}
      actions={<>
        <Button variant="secondary" icon={<RefreshCw size={14} aria-hidden="true" />} disabled={isFetching} onClick={() => void refresh()}>Refresh</Button>
        <Button variant="secondary" onClick={() => void exportApi.inventoryCsv().catch(() => toast.error("Export failed"))}>Export CSV</Button>
        {!isTrulyEmpty && <Button icon={<Upload size={14} aria-hidden="true" />} onClick={() => setImportOpen(true)}>Import stock</Button>}
        <Button variant="danger" icon={<Trash2 size={14} aria-hidden="true" />} disabled={!data?.total_positions || isFetching} onClick={() => setConfirmDeleteAll(true)}>Clear stock</Button>
      </>} />
    {isError ? <div className="rounded-2xl surface-glass"><ErrorState title="Stock could not be loaded" message="An empty position has not been confirmed." retryLabel="Retry stock" onRetry={() => void refresh()} /></div>
      : isTrulyEmpty ? <section className="rounded-2xl surface-glass p-6 sm:p-8">
        <Warehouse size={30} aria-hidden="true" className="text-accent" />
        <h2 className="t-section mt-4">Build your stock picture</h2>
        <p className="t-body mt-2 max-w-xl">Start with your catalogue, add sales history, then upload the quantities at each warehouse. Your own data will appear here.</p>
        <ol className="mt-6 grid gap-3 lg:grid-cols-3">
          <li className="rounded-xl border border-line p-4"><p className="text-xs text-content-muted">01 · Catalogue</p><Link className="focus-ring mt-2 block rounded font-medium text-accent" to="/workspace/products">Add products and SKUs</Link><p className="mt-1 text-sm text-content-muted">Give every variant a unique SKU code.</p></li>
          <li className="rounded-xl border border-line p-4"><p className="text-xs text-content-muted">02 · Demand</p><Link className="focus-ring mt-2 block rounded font-medium text-accent" to="/workspace/integrations">Add sales history</Link><p className="mt-1 text-sm text-content-muted">Include warehouse names to calculate local stock cover.</p></li>
          <li className="rounded-xl border border-line p-4"><p className="text-xs text-content-muted">03 · Stock</p><button type="button" onClick={() => setImportOpen(true)} className="focus-ring mt-2 flex items-center gap-2 rounded font-medium text-accent"><Upload size={15} aria-hidden="true" />Import stock</button><p className="mt-1 text-sm text-content-muted">Upload on-hand, reserved and arriving quantities.</p></li>
        </ol>
      </section> : <>
        {warehouses.isError && <div className="rounded-2xl surface-glass"><ErrorState title="Warehouse totals could not be loaded" retryLabel="Retry warehouses" onRetry={() => void warehouses.refetch()} /></div>}
        {places.length >= 2 && <WarehouseCards rows={places} selected={location} onSelect={(next) => { setLocation(next); setOffset(0); }} />}
        <section className="grid gap-4 sm:grid-cols-3" aria-label="Stock totals for current search and location">
          <MetricTile label="Stock in scope" provenance="recorded" value={data ? fmt(data.total_skus) : null} unit="SKUs" hint={data ? `Across ${fmt(data.total_positions)} stock positions` : undefined} />
          <MetricTile label="Available units" provenance="recorded" value={data ? fmt(data.totals.available_units) : null} hint="After reservations" />
          <MetricTile label="Arriving units" provenance="recorded" value={data ? fmt(data.totals.inbound_units) : null} hint="Open inbound quantities" />
        </section>
        <section className="space-y-4" aria-label="Stock by SKU">
          <FilterBar label="Stock filters" activeCount={activeFilters} onClear={clearFilters}
            filters={<>
              <div className="w-64"><Input type="search" label="Search stock" icon={<Search size={15} aria-hidden="true" />} value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} placeholder={`Product, SKU or ${word.one}`} /></div>
              <div className="w-48"><Select label="Location" value={location} onChange={(e) => { setLocation(e.target.value); setOffset(0); }} options={[{ value: "", label: "All locations" }, ...locationOptions]} /></div>
              <SegmentedControl label="Attention" value={attention} onChange={(v) => { setAttention(v); setOffset(0); }}
                options={attentionOptions} />
            </>}
            actions={<div className="w-56"><Select label="Sort" aria-label="Sort inventory" value={sort} onChange={(e) => { setSort(e.target.value as InventorySort); setOffset(0); }}
              options={[{ value: "sku", label: "SKU" }, { value: "available_asc", label: "Available: low to high" }, { value: "available_desc", label: "Available: high to low" }, { value: "freshness", label: "Freshest update" }]} /></div>} />
          {assumed.length > 0 && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">Replenishment time assumed: {assumed.join(", ")} days for some SKUs on this page. Add supplier lead times for more precise warnings.</p>}
          {rows.some(row => row.cov?.demand.basis === "period_average" || row.cov?.locations.some(loc => loc.demand_basis === "period_average")) && <p className="rounded-lg border border-line px-3 py-3 text-xs text-content-muted">Average-sales estimates are used where dated SKU history is unavailable. {word.One} cover assumes the reported period average continues. Confirm stock dates and supplier lead times before acting; these estimates do not generate purchase or transfer decisions.</p>}
          {selectedSkuIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-sm">
              <span className="font-medium text-content">{selectedSkuIds.size} SKU position{selectedSkuIds.size !== 1 ? "s" : ""} selected</span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setSelectedSkuIds(new Set())}>Deselect all</Button>
                <Button size="sm" variant="danger" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDeleteSelected(true)}>Delete Selected</Button>
              </div>
            </div>
          )}
          <DataTable data={rows} columns={tableColumns} rowKey={(r) => r.sku_id} caption="Stock by SKU" empty="No SKUs match these filters."
            selection={{ selected: selectedSkuIds, onChange: setSelectedSkuIds, label: (r) => r.sku_code, allLabel: "Select all SKUs on page" }}
            expandedRow={(row) => (expanded.has(row.sku_id) || location) ? <div id={`stores-${row.sku_id}`} className="grid gap-3 bg-surface-2 p-3 xl:grid-cols-2">{row.levels.map((level) => <StoreDetail key={level.location} level={level} name={nameOf(level.location)} word={word} cov={row.cov?.locations.find((c) => c.location === level.location)} sku={row.cov} recommendation={data?.recommendations?.find((r) => r.sku_id === row.sku_id && r.location?.trim().toLowerCase() === level.location.trim().toLowerCase())?.headline} />)}</div> : null} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-xs text-content-muted">{(data?.total_skus ?? 0) > 0 ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, data!.total_skus)} of ${data!.total_skus} matching SKUs` : "0 matching SKUs"} · Filters apply across the full result set.</p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" aria-label="Previous page" disabled={offset === 0 || isFetching} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</Button>
              <Button size="sm" variant="secondary" aria-label="Next page" disabled={offset + PAGE_SIZE >= (data?.total_skus ?? 0) || isFetching} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
            </div>
          </div>
        </section>
      </>}
    <ImportModal open={importOpen} onClose={() => setImportOpen(false)} title="Import warehouse stock" description={`Upload current quantities for each SKU and ${word.one}`} requiredColumns={REQUIRED_COLUMNS} optionalColumns={OPTIONAL_COLUMNS} tip={`Use the same ${word.one} names as your sales history. Re-importing updates the existing SKU/${word.one} position.`} onParse={handleParse} onImport={handleImport} onDownloadTemplate={downloadInventoryTemplate} />

    <ConfirmDialog
      open={confirmDeleteAll}
      onClose={() => setConfirmDeleteAll(false)}
      title="Clear All Stock Positions"
      tone="danger"
      loading={deleteAllMutation.isPending}
      confirmLabel="Delete All Stock"
      message={
        <p>
          Are you sure you want to delete ALL inventory stock positions for the <strong>{industry}</strong> industry? This action cannot be undone.
        </p>
      }
      onConfirm={() => deleteAllMutation.mutate()}
    />

    <ConfirmDialog
      open={confirmDeleteSelected}
      onClose={() => setConfirmDeleteSelected(false)}
      title="Delete Selected Stock Positions"
      tone="danger"
      loading={deleteSelectedMutation.isPending}
      confirmLabel={`Delete ${selectedSkuIds.size} Stock Position${selectedSkuIds.size !== 1 ? "s" : ""}`}
      message={
        <p>
          Are you sure you want to delete stock positions for <strong>{selectedSkuIds.size}</strong> selected SKU(s)? This action cannot be undone.
        </p>
      }
      onConfirm={() => deleteSelectedMutation.mutate()}
    />
  </div>;
};
