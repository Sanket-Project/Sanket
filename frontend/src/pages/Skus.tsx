import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  FileSpreadsheet,
  Sprout,
  Cpu,
  Shirt,
  Pill,
  Wrench,
  TrendingUp,
  Package,
  Clock,
  CheckCircle2,
  Upload,
  LayoutGrid,
  List,
  Trash2,
} from "@/components/ui/icons";
import clsx from "clsx";
import { skusApi } from "@/api/skus";
import { exportApi } from "@/api/export";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { FilterBar } from "@/components/ui/FilterBar";
import { MetricTile } from "@/components/ui/MetricTile";
import { DataTable, type Column } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { averageMargin, marginPct, nullsLast } from "@/utils/skuMetrics";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ImportModal } from "@/components/ui/ImportModal";
import { fmtNumber, fmtRelative } from "@/utils/format";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { getErrorMessage } from "@/utils/errors";

import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getProductImage, useProductImagesStore } from "@/stores/productImages";
import { industryDisplay } from "@/utils/colors";
import {
  parseFile,
  validateSkuRows,
  downloadSkuTemplate,
  SKU_REQUIRED_COLUMNS,
  SKU_ALL_COLUMNS,
} from "@/utils/csvImport";
import toast from "react-hot-toast";
import type { Sku, IndustryCode } from "@/types/api";

// ─────────────────────────────────────────────────────────────────────────────
// Industry config
// ─────────────────────────────────────────────────────────────────────────────
const INDUSTRY_ICONS: Record<IndustryCode, React.ReactNode> = {
  agrocenter: <Sprout size={16} />,
  electronics: <Cpu size={16} />,
  fashion: <Shirt size={16} />,
  pharma: <Pill size={16} />,
  hardware: <Wrench size={16} />,
};

const INDUSTRY_FIELD_LABELS: Record<IndustryCode, { cost: string; price: string; lead: string; moq: string; safety: string; reorder: string }> = {
  agrocenter: { cost: "Input Cost", price: "Selling Price", lead: "Delivery Lead", moq: "Min. Order Qty", safety: "Safety Buffer", reorder: "Reorder Trigger" },
  electronics: { cost: "Unit Cost", price: "Retail Price", lead: "Component Lead", moq: "Min. Order Qty", safety: "Safety Stock", reorder: "Reorder Point" },
  fashion: { cost: "COGS/Unit", price: "Retail Price", lead: "Production Lead", moq: "Min. Run Qty", safety: "Safety Stock", reorder: "Reorder Point" },
  pharma: { cost: "COGS/Unit", price: "WAC Price", lead: "Manufacturing Lead", moq: "Min. Batch Qty", safety: "Safety Level", reorder: "Reorder Signal" },
  hardware: { cost: "Unit Cost", price: "Trade Price", lead: "Supplier Lead", moq: "Min. Order Qty", safety: "Safety Stock", reorder: "Reorder Point" },
};


// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function leadToneClass(days: number | null) {
  if (days == null) return "text-content-subtle dark:text-content-muted";
  if (days > 45) return "text-rose-700 dark:text-rose-300";
  if (days > 25) return "text-amber-700 dark:text-amber-300";
  return "text-emerald-700 dark:text-emerald-300";
}

function stockHealthLabel(s: Sku): { label: string; tone: "good" | "warn" | "low" } {
  // Inventory planning params not configured yet — don't infer a health status.
  if (s.safety_stock == null || s.reorder_point == null) return { label: "—", tone: "warn" };
  if (s.safety_stock >= s.reorder_point * 0.6) return { label: "Healthy", tone: "good" };
  if (s.safety_stock >= s.reorder_point * 0.3) return { label: "Low Buffer", tone: "warn" };
  return { label: "At Risk", tone: "low" };
}

// ─────────────────────────────────────────────────────────────────────────────
// SKU Card (grid view)
// ─────────────────────────────────────────────────────────────────────────────
// The checkbox is a sibling of the open button: interactive content cannot nest.
function SkuCard({ sku, fields, images, isSelected, onToggleSelect, onOpen }: {
  sku: Sku;
  fields: typeof INDUSTRY_FIELD_LABELS["fashion"];
  images: Record<string, string>;
  isSelected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
}) {
  const { formatPrice } = useFormattedCurrency();
  const margin = marginPct(sku);
  const health = stockHealthLabel(sku);
  const healthCls = health.tone === "good" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : health.tone === "warn" ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200"
    : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300";
  const imgUrl = getProductImage(sku.id, sku.industry, images, `${sku.sku_code} ${sku.description ?? ""}`);

  return (
    <article className={clsx("group relative overflow-hidden rounded-2xl border bg-surface shadow-sm transition-colors duration-fast ease-standard", isSelected ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-line-strong")}>
      <button type="button" onClick={onOpen} className="focus-ring block w-full text-left" aria-label={`Open ${sku.sku_code}`}>
        <div className="h-36 overflow-hidden bg-surface-2"><img src={imgUrl} alt="" className="h-full w-full object-cover" /></div>
        <div className="p-5">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="mb-1.5 block w-fit rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-content-muted">{sku.sku_code}</span>
              <p className="t-card line-clamp-2">{sku.description ?? "—"}</p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-content-muted">
              <span aria-hidden="true" className={clsx("h-1.5 w-1.5 rounded-full", sku.is_active ? "bg-emerald-500" : "bg-surface-3")} />
              {sku.is_active ? "Active" : "Inactive"}
            </span>
          </div>
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="text-xl font-semibold tabular-nums text-content">{sku.unit_price != null ? formatPrice(Number(sku.unit_price), sku.currency) : "—"}</div>
              <div className="text-[11px] text-content-subtle">{fields.price}</div>
            </div>
            <div className="text-right">
              <div className={clsx("text-lg font-semibold tabular-nums", margin == null ? "text-content-subtle" : margin >= 40 ? "text-emerald-700 dark:text-emerald-300" : margin >= 20 ? "text-amber-700 dark:text-amber-300" : "text-rose-700 dark:text-rose-300")}>{margin == null ? "—" : `${margin.toFixed(1)}%`}</div>
              <div className="text-[11px] text-content-subtle">margin</div>
            </div>
          </div>
          <dl className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-surface-2 p-2"><dd className={clsx("text-sm font-medium", leadToneClass(sku.lead_time_days))}>{sku.lead_time_days != null ? `${sku.lead_time_days}d` : "—"}</dd><dt className="mt-0.5 text-[10px] text-content-subtle">lead time</dt></div>
            <div className="rounded-lg bg-surface-2 p-2"><dd className="text-sm font-medium text-content">{fmtNumber(sku.moq)}</dd><dt className="mt-0.5 text-[10px] text-content-subtle">{fields.moq}</dt></div>
            <div className="rounded-lg bg-surface-2 p-2"><dd className="text-sm font-medium text-content">{fmtNumber(sku.safety_stock)}</dd><dt className="mt-0.5 text-[10px] text-content-subtle">safety</dt></div>
          </dl>
          <div className="flex items-center justify-between">
            <span className={clsx("rounded-full border px-2 py-0.5 text-[10px] font-medium", health.label === "—" ? "border-line text-content-subtle" : healthCls)}>{health.label === "—" ? "Health —" : health.label}</span>
            <span className="text-[11px] text-content-subtle">{fmtRelative(sku.updated_at)}</span>
          </div>
        </div>
      </button>
      <label className="absolute right-2.5 top-2.5 grid h-7 w-7 cursor-pointer place-items-center rounded-md bg-surface shadow-sm">
        <input type="checkbox" checked={isSelected} onChange={onToggleSelect} aria-label={`Select ${sku.sku_code}`} className="focus-ring h-4 w-4 rounded border-line-strong accent-[var(--accent)]" />
      </label>
    </article>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
type ViewMode = "grid" | "list";
type FilterStatus = "all" | "active" | "inactive";
type SortKey = "sku_code" | "unit_price" | "margin" | "lead_time_days" | "updated_at";

export const SkusPage = () => {
  const navigate = useNavigate();
  const industry = useWorkspaceIndustry();
  const images = useProductImagesStore((s) => s.images);
  const displayName = industryDisplay[industry];
  const icon = INDUSTRY_ICONS[industry];
  const fields = INDUSTRY_FIELD_LABELS[industry];
  const { formatPrice } = useFormattedCurrency();

  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [sortKey, setSortKey] = useState<SortKey>("updated_at");
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const qc = useQueryClient();

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const { data: liveSkus, isPending, isError, refetch } = useQuery({
    queryKey: ["skus", "list", "all"],
    queryFn: () => skusApi.listAll(),
    retry: 1,
  });

  const skus: Sku[] = useMemo(() => liveSkus || [], [liveSkus]);

  const deleteAllMutation = useMutation({
    mutationFn: () => skusApi.deleteAll(),
    onSuccess: (res) => {
      toast.success(`Deleted all ${res.deleted} SKUs`);
      setSelectedIds(new Set());
      setConfirmDeleteAll(false);
      qc.invalidateQueries({ queryKey: ["skus"] });
      qc.invalidateQueries({ queryKey: ["inventory"] });
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Failed to delete all SKUs"));
      setConfirmDeleteAll(false);
    },
  });

  const deleteSelectedMutation = useMutation({
    mutationFn: () => skusApi.deleteMany(Array.from(selectedIds)),
    onSuccess: (res) => {
      toast.success(`Deleted ${res.deleted} SKU${res.deleted !== 1 ? "s" : ""}`);
      setSelectedIds(new Set());
      setConfirmDeleteSelected(false);
      qc.invalidateQueries({ queryKey: ["skus"] });
      qc.invalidateQueries({ queryKey: ["inventory"] });
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Failed to delete selected SKUs"));
      setConfirmDeleteSelected(false);
    },
  });

  const filtered = useMemo(() => {
    let list = skus;
    if (filterStatus === "active") list = list.filter((s) => s.is_active);
    if (filterStatus === "inactive") list = list.filter((s) => !s.is_active);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((s) =>
        s.sku_code.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q) ||
        (s.external_id ?? "").toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case "sku_code": return a.sku_code.localeCompare(b.sku_code);
        case "unit_price": return nullsLast(a.unit_price != null ? Number(a.unit_price) : null, b.unit_price != null ? Number(b.unit_price) : null, -1);
        case "margin": return nullsLast(marginPct(a), marginPct(b), -1);
        case "lead_time_days": return nullsLast(a.lead_time_days, b.lead_time_days, 1);
        case "updated_at": return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
        default: return 0;
      }
    });
  }, [skus, query, filterStatus, sortKey]);

  const activeCount = skus.filter((s) => s.is_active).length;
  const highLeadCount = skus.filter((s) => s.lead_time_days != null && s.lead_time_days > 45).length;
  const margin = averageMargin(skus);
  const columns: Column<Sku>[] = [
    { key: "code", header: "SKU", rowHeader: true, priority: "primary", render: (s) => <span><span className="block font-mono text-xs font-medium text-content">{s.sku_code}</span><span className="block truncate text-xs text-content-subtle">{s.description ?? ""}</span></span> },
    { key: "price", header: fields.price, align: "right", render: (s) => (s.unit_price != null ? formatPrice(Number(s.unit_price), s.currency) : "—") },
    { key: "margin", header: "Margin", align: "right", render: (s) => { const m = marginPct(s); return m == null ? "—" : `${m.toFixed(1)}%`; } },
    { key: "lead", header: fields.lead, align: "right", render: (s) => <span className={leadToneClass(s.lead_time_days)}>{s.lead_time_days != null ? `${s.lead_time_days}d` : "—"}</span> },
    { key: "safety", header: fields.safety, align: "right", priority: "secondary", render: (s) => fmtNumber(s.safety_stock) },
    { key: "health", header: "Health", priority: "hidden-mobile", render: (s) => stockHealthLabel(s).label },
    { key: "updated", header: "Updated", align: "right", priority: "hidden-mobile", render: (s) => fmtRelative(s.updated_at) },
  ];
  // The "Sort SKUs" select owns ordering, so columns carry no competing sortValue.

  const header = (
        <PageHeader eyebrow={<>{icon} {displayName}</>} title="SKU Catalogue"
          description="All stock-keeping units for this industry. Each SKU carries cost, pricing, lead time, and safety stock values that flow directly into demand forecasts and replenishment logic."
          actions={<>
            <Button variant="secondary" icon={<FileSpreadsheet size={14} aria-hidden="true" />} onClick={() => exportApi.skusCsv().catch(() => toast.error("Export failed"))}>Export CSV</Button>
            <Button variant="secondary" icon={<Upload size={14} aria-hidden="true" />} onClick={() => setImportOpen(true)}>Import CSV</Button>
            <Button variant="danger" icon={<Trash2 size={14} aria-hidden="true" />} disabled={skus.length === 0} onClick={() => setConfirmDeleteAll(true)}>Delete All</Button>
          </>} />
  );
  if (isPending) return <div className="space-y-6">{header}<LoadingState variant="table" label="Loading SKU catalogue" /></div>;
  if (isError) return <div className="space-y-6">{header}<div className="rounded-2xl border border-line bg-surface"><ErrorState title="The SKU catalogue could not be loaded." message="This is not an empty catalogue." retryLabel="Retry SKUs" onRetry={() => void refetch()} /></div></div>;

  return (
    <div className="space-y-6" data-industry={industry}>
      {header}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Total SKUs" provenance="recorded" value={skus.length} hint={`${activeCount} active`} icon={<Package size={16} aria-hidden="true" />} />
        <MetricTile label="Active SKUs" provenance="recorded" value={activeCount} hint={`${skus.length - activeCount} inactive`} icon={<CheckCircle2 size={16} aria-hidden="true" />} />
        <MetricTile label="Long-lead SKUs" provenance="recorded" value={highLeadCount} hint="Lead time over 45 days" tone={highLeadCount > 0 ? "warning" : "default"} icon={<Clock size={16} aria-hidden="true" />} />
        <MetricTile label="Average margin" provenance="recorded" value={margin.value == null ? null : margin.value.toFixed(1)} unit="%"
          hint={`Across ${margin.priced} of ${skus.length} SKUs with a price and cost`} unavailableReason="No SKU has both a price and a cost" icon={<TrendingUp size={16} aria-hidden="true" />} />
      </div>

      <FilterBar label="SKU filters" activeCount={(query ? 1 : 0) + (filterStatus !== "all" ? 1 : 0)} onClear={() => { setQuery(""); setFilterStatus("all"); }}
        filters={<>
          <div className="w-64"><Input icon={<Search size={14} aria-hidden="true" />} label="Search SKUs" placeholder="Search code, name, external ID…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <SegmentedControl label="SKU status" value={filterStatus} onChange={setFilterStatus} options={[{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
          <div className="w-52"><Select label="Sort" aria-label="Sort SKUs" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} options={[
            { value: "updated_at", label: "Recently updated" }, { value: "sku_code", label: "SKU code" }, { value: "unit_price", label: "Price, high to low" },
            { value: "margin", label: "Margin, high to low" }, { value: "lead_time_days", label: "Lead time, short to long" }]} /></div>
        </>}
        actions={<SegmentedControl label="Catalogue view" value={viewMode} onChange={setViewMode} options={[
          { value: "grid", label: <span className="inline-flex items-center gap-1.5"><LayoutGrid size={14} aria-hidden="true" />Grid</span> },
          { value: "list", label: <span className="inline-flex items-center gap-1.5"><List size={14} aria-hidden="true" />List</span> },
        ]} />} />

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-sm">
          <span className="font-medium text-content">{selectedIds.size} of {skus.length} SKU{selectedIds.size !== 1 ? "s" : ""} selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>Deselect All</Button>
            <Button size="sm" variant="secondary" onClick={() => setSelectedIds(new Set(filtered.map((s) => s.id)))}>Select Filtered ({filtered.length})</Button>
            <Button size="sm" variant="danger" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDeleteSelected(true)}>Delete Selected ({selectedIds.size})</Button>
          </div>
        </div>
      )}

      {skus.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface"><EmptyState icon={<Package size={22} aria-hidden="true" />} title="Your SKU Catalogue is Empty" description="Import SKUs via CSV to get started." /></div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface"><EmptyState icon={<Package size={22} aria-hidden="true" />} title="No SKUs match your search" description="Try adjusting your filter or search term." /></div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((s) => <SkuCard key={s.id} sku={s} fields={fields} images={images} isSelected={selectedIds.has(s.id)} onToggleSelect={() => toggleSelect(s.id)} onOpen={() => navigate(`/workspace/skus/${s.id}`)} />)}
        </div>
      ) : (
        <DataTable data={filtered} columns={columns} rowKey={(s) => s.id} caption="SKUs" mobile="cards" onRowClick={(s) => navigate(`/workspace/skus/${s.id}`)}
          selection={{ selected: selectedIds, onChange: setSelectedIds, label: (s) => s.sku_code, allLabel: "Select all SKUs" }} />
      )}

      <p className="text-center text-xs text-content-subtle">
        Showing <strong className="text-content-muted">{filtered.length}</strong> of <strong className="text-content-muted">{skus.length}</strong> SKUs
      </p>

      {/* ── Import Modal ── */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import SKUs"
        description="Upload a CSV or Excel file to bulk-add SKUs and link them to existing products"
        requiredColumns={SKU_REQUIRED_COLUMNS}
        optionalColumns={SKU_ALL_COLUMNS.filter(
          (c) => !SKU_REQUIRED_COLUMNS.includes(c as (typeof SKU_REQUIRED_COLUMNS)[number]),
        )}
        tip='"product_external_id" must match the external_id of an existing product. Import products first if needed.'
        onDownloadTemplate={downloadSkuTemplate}
        onParse={async (file) => {
          const parsed = await parseFile(file);
          const validation = validateSkuRows(parsed.rows);
          return { parsed, validation };
        }}
        onImport={async (rows, onProgress) => {
          const result = await skusApi.bulkCreate(rows, onProgress);
          qc.invalidateQueries({ queryKey: ["skus"] });
          if (result.created > 0) {
            toast.success(`${result.created} SKU${result.created !== 1 ? "s" : ""} imported`);
          }
          return result;
        }}
      />

      {/* ── Confirm Delete All Dialog ── */}
      <ConfirmDialog
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        title="Delete All SKUs"
        tone="danger"
        loading={deleteAllMutation.isPending}
        confirmLabel="Delete All SKUs"
        message={
          <div className="space-y-2 text-sm text-content-muted dark:text-content-subtle">
            <p>
              Are you sure you want to delete all <strong>{skus.length}</strong> SKUs in the{" "}
              <strong>{displayName}</strong> catalogue?
            </p>
            <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
              This action permanently deletes all SKU records and stock positions in this industry. It cannot be undone.
            </p>
          </div>
        }
        onConfirm={() => deleteAllMutation.mutate()}
      />

      {/* ── Confirm Delete Selected Dialog ── */}
      <ConfirmDialog
        open={confirmDeleteSelected}
        onClose={() => setConfirmDeleteSelected(false)}
        title="Delete Selected SKUs"
        tone="danger"
        loading={deleteSelectedMutation.isPending}
        confirmLabel={`Delete ${selectedIds.size} SKU${selectedIds.size !== 1 ? "s" : ""}`}
        message={
          <div className="space-y-2 text-sm text-content-muted dark:text-content-subtle">
            <p>
              Are you sure you want to delete the <strong>{selectedIds.size}</strong> selected SKUs?
            </p>
            <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
              This action cannot be undone.
            </p>
          </div>
        }
        onConfirm={() => deleteSelectedMutation.mutate()}
      />
    </div>
  );
};
