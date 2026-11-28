import { useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Search,
  Upload,
  Image as ImageIcon,
  FileSpreadsheet,
  Sprout,
  Cpu,
  Shirt,
  Pill,
  Wrench,
  LayoutGrid,
  List,
  Package,
  Tag,
  CheckCircle2,
  Clock,
  XCircle,
  Star,
  Trash2,
} from "@/components/ui/icons";
import clsx from "clsx";
import toast from "react-hot-toast";
import { productsApi, type ProductCreateBody } from "@/api/products";
import { skusApi } from "@/api/skus";
import { exportApi } from "@/api/export";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ProductCleanup } from "@/components/products/ProductCleanup";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { FilterBar } from "@/components/ui/FilterBar";
import { MetricTile } from "@/components/ui/MetricTile";
import { DataTable, type Column } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { ImportModal } from "@/components/ui/ImportModal";
import { fmtRelative } from "@/utils/format";
import { getErrorMessage } from "@/utils/errors";
import type { Product, ProductStatus, IndustryCode } from "@/types/api";
import { useProductImagesStore, getProductImage } from "@/stores/productImages";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { industryDisplay } from "@/utils/colors";
import { styleNoun } from "@/utils/catalog";
import {
  parseFile,
  validateProductRows,
  downloadProductTemplate,
  PRODUCT_REQUIRED_COLUMNS,
  PRODUCT_ALL_COLUMNS,
} from "@/utils/csvImport";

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

const INDUSTRY_CATEGORY_HINTS: Record<IndustryCode, string[]> = {
  agrocenter: ["Fertilizers", "Seeds", "Pesticides", "Irrigation", "Soil Amendments"],
  electronics: ["Smartphones", "Laptops", "Audio", "Smart Home", "Tablets", "Accessories"],
  fashion: ["Women's Apparel", "Men's Apparel", "Footwear", "Accessories", "Bags"],
  pharma: ["Oncology", "Allergy", "Metabolic", "Antibiotics", "Cardiovascular"],
  hardware: ["Power Tools", "Fasteners", "Electrical", "Plumbing", "Building Materials", "Safety"],
};

// ─────────────────────────────────────────────────────────────────────────────
// Status config
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_CONFIG: Record<ProductStatus, { label: string; cls: string; icon: React.ReactNode }> = {
  active: { label: "Active", cls: "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30", icon: <CheckCircle2 size={10} /> },
  seasonal: { label: "Seasonal", cls: "text-sky-700 dark:text-sky-300 bg-sky-500/10 border-sky-500/30", icon: <Clock size={10} /> },
  clearance: { label: "Clearance", cls: "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30", icon: <Tag size={10} /> },
  pre_launch: { label: "Pre-Launch", cls: "text-accent dark:text-accent bg-accent-soft dark:bg-accent-soft/20 border-accent/20 dark:border-accent/40", icon: <Star size={10} /> },
  discontinued: { label: "Discontinued", cls: "text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30", icon: <XCircle size={10} /> },
};


// ─────────────────────────────────────────────────────────────────────────────
// Product Card (grid view)
// ─────────────────────────────────────────────────────────────────────────────
// The checkbox is a sibling of the open button: interactive content cannot nest.
function ProductCard({ product, images, skuCount, isSelected, onToggleSelect, onOpen }: {
  product: Product;
  images: Record<string, string>;
  skuCount: number | null;
  isSelected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
}) {
  const imgUrl = getProductImage(product.id, product.industry, images, [product.name, product.brand, product.category, product.subcategory].filter(Boolean).join(" "));
  const status = STATUS_CONFIG[product.status];
  return (
    <article className={clsx("group relative overflow-hidden rounded-2xl border bg-surface shadow-sm transition-colors duration-fast ease-standard", isSelected ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-line-strong")}>
      <button type="button" onClick={onOpen} className="focus-ring block w-full text-left" aria-label={`Open ${product.name}`}>
        <div className="relative h-44 overflow-hidden bg-surface-2">
          <img src={imgUrl} alt="" className="h-full w-full object-cover" />
          <span className={clsx("absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", status.cls)}>{status.icon} {status.label}</span>
        </div>
        <div className="p-4">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            {product.brand && <span className="t-label truncate">{product.brand}</span>}
            <span className="ml-auto shrink-0 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-content-muted">{product.category}</span>
          </div>
          <h3 className="t-card line-clamp-2">{product.name}</h3>
          {product.subcategory && <p className="mt-1 text-xs text-content-subtle">{product.subcategory}</p>}
          <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[11px] text-content-subtle">
            <span>{skuCount == null ? "SKUs —" : `${skuCount} SKU${skuCount === 1 ? "" : "s"}`}</span>
            <span>{fmtRelative(product.updated_at)}</span>
          </div>
        </div>
      </button>
      <label className="absolute right-2.5 top-2.5 grid h-7 w-7 cursor-pointer place-items-center rounded-md bg-surface shadow-sm">
        <input type="checkbox" checked={isSelected} onChange={onToggleSelect} aria-label={`Select ${product.name}`} className="focus-ring h-4 w-4 rounded border-line-strong accent-[var(--accent)]" />
      </label>
    </article>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
type ViewMode = "grid" | "list";
type FilterStatus = "all" | ProductStatus;

export const ProductsPage = () => {
  const navigate = useNavigate();
  const industry = useWorkspaceIndustry();
  const tenantId = useAuthStore((state) => state.tenantId);
  const displayName = industryDisplay[industry];
  const icon = INDUSTRY_ICONS[industry];
  const categoryHints = INDUSTRY_CATEGORY_HINTS[industry];

  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [filterCategory, setFilterCategory] = useState("all");
  const [pageState, setPageState] = useState({ scope: "", page: 0 });
  const [addProductOpen, setAddProductOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"manual" | "import">("manual");
  const [uploadFile, setUploadFile] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const qc = useQueryClient();
  const { images, uploadImage } = useProductImagesStore();

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const { data: liveProducts, isPending, isError, refetch } = useQuery({
    queryKey: ["products", "list", tenantId, industry],
    queryFn: () => productsApi.listAll(),
    retry: 1,
  });

  const products: Product[] = useMemo(() => liveProducts || [], [liveProducts]);

  const create = useMutation({
    mutationFn: (body: ProductCreateBody) => productsApi.create(body),
    onSuccess: (newProduct) => {
      toast.success("Product created");
      if (uploadFile && newProduct?.id) uploadImage(newProduct.id, uploadFile);
      qc.invalidateQueries({ queryKey: ["products"] });
      setAddProductOpen(false);
      setUploadFile(null);
    },
    onError: () => toast.error("Failed to create product"),
  });

  const deleteAllMutation = useMutation({
    mutationFn: () => productsApi.deleteAll(),
    onSuccess: (res) => {
      toast.success(
        res.cascaded_skus > 0
          ? `Deleted all ${res.deleted} products and ${res.cascaded_skus} SKUs`
          : `Deleted all ${res.deleted} products`
      );
      setSelectedIds(new Set());
      setConfirmDeleteAll(false);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      qc.invalidateQueries({ queryKey: ["inventory"] });
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Failed to delete all products"));
      setConfirmDeleteAll(false);
    },
  });

  const deleteSelectedMutation = useMutation({
    mutationFn: () => productsApi.deleteMany(Array.from(selectedIds)),
    onSuccess: (res) => {
      toast.success(
        res.cascaded_skus > 0
          ? `Deleted ${res.deleted} products and ${res.cascaded_skus} SKUs`
          : `Deleted ${res.deleted} products`
      );
      setSelectedIds(new Set());
      setConfirmDeleteSelected(false);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      qc.invalidateQueries({ queryKey: ["inventory"] });
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Failed to delete selected products"));
      setConfirmDeleteSelected(false);
    },
  });

  // Unique categories from current product list
  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category)));
    return cats.sort();
  }, [products]);

  // Filtered + sorted products
  const filtered = useMemo(() => {
    let list = products;
    if (filterStatus !== "all") list = list.filter((p) => p.status === filterStatus);
    if (filterCategory !== "all") list = list.filter((p) => p.category === filterCategory);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.brand ?? "").toLowerCase().includes(q) ||
          (p.external_id ?? "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [products, query, filterStatus, filterCategory]);

  // Summary counts
  const activeCount = products.filter((p) => p.status === "active").length;
  const categories_count = new Set(products.map((p) => p.category)).size;
  const prelaunchCount = products.filter((p) => p.status === "pre_launch").length;

  // SKUs still parked in "Imported items" — the Buying Sheet needs them in styles.
  const { data: organize } = useQuery({
    queryKey: ["products", "organize", "summary", tenantId],
    queryFn: productsApi.organizeSummary,
    staleTime: 30_000,
  });
  const ungrouped = organize?.ungrouped_count ?? 0;

  // Real SKU counts per product, grouped from the live SKU list.
  const { data: liveSkus, isError: skusFailed } = useQuery({
    queryKey: ["skus", "counts-by-product", tenantId, industry],
    queryFn: () => skusApi.listAll(),
    retry: 1,
  });
  const skuCountMap: Record<string, number> = useMemo(() => {
    const map: Record<string, number> = {};
    (liveSkus ?? []).forEach((s) => {
      map[s.product_id] = (map[s.product_id] ?? 0) + 1;
    });
    return map;
  }, [liveSkus]);

  const statuses: FilterStatus[] = ["all", "active", "seasonal", "pre_launch", "clearance", "discontinued"];
  const pageScope = JSON.stringify([tenantId, industry, query, filterStatus, filterCategory]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 24));
  const page = pageState.scope === pageScope ? Math.min(pageState.page, pageCount - 1) : 0;
  const visible = filtered.slice(page * 24, (page + 1) * 24);
  // A product absent from a loaded SKU list has zero SKUs; an unloaded list says nothing.
  const skuCount = (id: string): number | null => (skusFailed || !liveSkus ? null : skuCountMap[id] ?? 0);
  const columns: Column<Product>[] = [
    { key: "name", header: "Product", rowHeader: true, priority: "primary", sortValue: (p) => p.name, render: (p) => (
        <span className="flex items-center gap-3">
          <img src={getProductImage(p.id, p.industry, images, [p.name, p.brand, p.category, p.subcategory].filter(Boolean).join(" "))} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-line object-cover" />
          <span className="min-w-0"><span className="block truncate font-medium text-content">{p.name}</span><span className="block truncate text-xs text-content-subtle">{[p.brand, p.category, p.subcategory].filter(Boolean).join(" · ")}</span></span>
        </span>) },
    { key: "status", header: "Status", sortValue: (p) => STATUS_CONFIG[p.status].label, render: (p) => <span className={clsx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", STATUS_CONFIG[p.status].cls)}>{STATUS_CONFIG[p.status].icon} {STATUS_CONFIG[p.status].label}</span> },
    { key: "skus", header: "SKUs", align: "right", sortValue: (p) => skuCount(p.id), render: (p) => skuCount(p.id) ?? "—" },
    { key: "updated", header: "Updated", align: "right", priority: "secondary", sortValue: (p) => p.updated_at, render: (p) => fmtRelative(p.updated_at) },
  ];

  const header = (
        <PageHeader eyebrow={<>{icon} {displayName}</>} title="Product Catalogue"
          description="All products in this industry. Each product groups one or more SKUs that carry pricing, lead time, and stock parameters for forecasting."
          actions={<>
            <Button variant="secondary" icon={<FileSpreadsheet size={14} aria-hidden="true" />} onClick={() => exportApi.productsCsv().catch(() => toast.error("Export failed"))}>Export CSV</Button>
            <Button variant="secondary" icon={<Upload size={14} aria-hidden="true" />} onClick={() => { setAddProductOpen(true); setModalTab("import"); }}>Import CSV</Button>
            <Button icon={<Plus size={14} aria-hidden="true" />} onClick={() => { setAddProductOpen(true); setModalTab("manual"); }}>New Product</Button>
            <Button variant="danger" icon={<Trash2 size={14} aria-hidden="true" />} disabled={products.length === 0} onClick={() => setConfirmDeleteAll(true)}>Delete All</Button>
          </>} />
  );
  if (isPending) return <div className="space-y-6">{header}<LoadingState variant="table" label="Loading product catalogue" /></div>;
  if (isError) return <div className="space-y-6">{header}<div className="rounded-2xl surface-glass"><ErrorState title="The product catalogue could not be loaded." retryLabel="Retry catalogue" onRetry={() => void refetch()} /></div></div>;
  return (
    <div className="space-y-6" data-industry={industry}>
      <ProductCleanup skus={liveSkus || []} />
      {header}
      {ungrouped > 0 && (
        <section aria-label={`Items not in a ${styleNoun(industry)}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-content">
              {ungrouped} item{ungrouped === 1 ? " isn't" : "s aren't"} in a {styleNoun(industry)} yet. The Buying Sheet needs {styleNoun(industry, true)} to plan buys.
            </p>
            <p className="mt-0.5 text-xs text-content-muted">Or re-upload your catalog file. We'll group it for you.</p>
          </div>
          <Link to="/workspace/products/organize" className="focus-ring inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white">
            Organize into {styleNoun(industry, true)}
          </Link>
        </section>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Total products" provenance="recorded" value={products.length} hint="In this catalogue" icon={<Package size={16} aria-hidden="true" />} />
        <MetricTile label="Active" provenance="recorded" value={activeCount} hint="Status set to active" icon={<CheckCircle2 size={16} aria-hidden="true" />} />
        <MetricTile label="Categories" provenance="recorded" value={categories_count} hint={categories.slice(0, 2).join(", ") || undefined} icon={<Tag size={16} aria-hidden="true" />} />
        <MetricTile label="Pre-launch" provenance="recorded" value={prelaunchCount} hint="Status set to pre-launch" icon={<Star size={16} aria-hidden="true" />} />
      </div>

      <FilterBar label="Catalogue filters" activeCount={(query ? 1 : 0) + (filterStatus !== "all" ? 1 : 0) + (filterCategory !== "all" ? 1 : 0)}
        onClear={() => { setQuery(""); setFilterStatus("all"); setFilterCategory("all"); }}
        filters={<>
          <div className="w-64"><Input icon={<Search size={14} aria-hidden="true" />} label="Search products" placeholder="Search name, brand, category…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <div className="w-44"><Select label="Status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as FilterStatus)} options={statuses.map((s) => ({ value: s, label: s === "all" ? "All statuses" : STATUS_CONFIG[s].label }))} /></div>
          <div className="w-48"><Select label="Category" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} options={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]} /></div>
        </>}
        actions={<SegmentedControl label="Catalogue view" value={viewMode} onChange={setViewMode} options={[
          { value: "grid", label: <span className="inline-flex items-center gap-1.5"><LayoutGrid size={14} aria-hidden="true" />Grid</span> },
          { value: "list", label: <span className="inline-flex items-center gap-1.5"><List size={14} aria-hidden="true" />List</span> },
        ]} />} />
      {skusFailed && <p role="status" className="text-xs text-content-subtle">SKU counts are unavailable because the SKU list could not be loaded.</p>}

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-sm">
          <span className="font-medium text-content">{selectedIds.size} of {products.length} product{selectedIds.size !== 1 ? "s" : ""} selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>Deselect All</Button>
            <Button size="sm" variant="secondary" onClick={() => setSelectedIds(new Set(filtered.map((p) => p.id)))}>Select Filtered ({filtered.length})</Button>
            <Button size="sm" variant="danger" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDeleteSelected(true)}>Delete Selected ({selectedIds.size})</Button>
          </div>
        </div>
      )}

      {products.length === 0 ? (
        <div className="rounded-2xl surface-glass"><EmptyState icon={<Package size={22} aria-hidden="true" />} title="Your Product Catalogue is Empty" description='Import a product catalog via CSV or click "New Product" to get started.' /></div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl surface-glass"><EmptyState icon={<Package size={22} aria-hidden="true" />} title="No products match your search" description="Try adjusting your filter or search term." /></div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((p) => <ProductCard key={p.id} product={p} images={images} skuCount={skuCount(p.id)} isSelected={selectedIds.has(p.id)} onToggleSelect={() => toggleSelect(p.id)} onOpen={() => navigate(`/workspace/products/${p.id}`)} />)}
        </div>
      ) : (
        <DataTable data={visible} columns={columns} rowKey={(p) => p.id} caption="Products" mobile="cards" onRowClick={(p) => navigate(`/workspace/products/${p.id}`)}
          selection={{ selected: selectedIds, onChange: setSelectedIds, label: (p) => p.name, allLabel: "Select all products on page" }} />
      )}

      <p className="text-center text-xs text-content-subtle">
        Showing <strong className="text-content-muted">{visible.length}</strong> of <strong className="text-content-muted">{filtered.length}</strong> matching products
      </p>
      <nav aria-label="Product pages" className="flex items-center justify-center gap-4">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPageState({ scope: pageScope, page: page - 1 })}>Previous page</Button>
        <span className="text-sm text-content-muted">Page {page + 1} of {pageCount}</span>
        <Button variant="secondary" disabled={page + 1 >= pageCount} onClick={() => setPageState({ scope: pageScope, page: page + 1 })}>Next page</Button>
      </nav>

      {/* ── Unified Add / Import Modal ── */}
      <ImportModal
        open={addProductOpen}
        onClose={() => {
          setAddProductOpen(false);
          setUploadFile(null);
        }}
        defaultTab={modalTab}
        title="Import Products"
        description="Upload a CSV or Excel file to bulk-add products from your warehouse catalog"
        requiredColumns={PRODUCT_REQUIRED_COLUMNS}
        optionalColumns={PRODUCT_ALL_COLUMNS.filter(
          (c) => !PRODUCT_REQUIRED_COLUMNS.includes(c as (typeof PRODUCT_REQUIRED_COLUMNS)[number]),
        )}
        tip='Use "external_id" to link SKUs later. Duplicates (same external_id) are automatically skipped.'
        onDownloadTemplate={downloadProductTemplate}
        onParse={async (file) => {
          const parsed = await parseFile(file);
          const validation = validateProductRows(parsed.rows);
          return { parsed, validation };
        }}
        onImport={async (rows, onProgress) => {
          const result = await productsApi.bulkCreate(rows, onProgress);
          qc.invalidateQueries({ queryKey: ["products"] });
          if (result.created > 0) {
            toast.success(`${result.created} product${result.created !== 1 ? "s" : ""} imported`);
          }
          return result;
        }}
        manualEntry={{
          label: "Single Product",
          submitLabel: "Create Product",
          isSubmitting: create.isPending,
          onSubmit: () => {
            const form = document.getElementById("create-product-form") as HTMLFormElement;
            form?.requestSubmit();
          },
          content: (
            <form
              id="create-product-form"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                create.mutate({
                  name: String(fd.get("name") ?? ""),
                  brand: (fd.get("brand") as string) || undefined,
                  category: String(fd.get("category") ?? ""),
                  subcategory: (fd.get("subcategory") as string) || undefined,
                  external_id: (fd.get("external_id") as string) || undefined,
                });
              }}
            >
              {/* Image upload */}
              <div className="space-y-2">
                <span className="label">Product Image (optional)</span>
                <div className="flex items-center gap-4">
                  <div className="h-16 w-16 rounded-2xl border border-line dark:border-line overflow-hidden bg-surface dark:bg-surface/60 flex items-center justify-center shadow-inner shrink-0 relative group/upload">
                    {uploadFile ? (
                      <>
                        <img src={uploadFile} alt="Preview" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setUploadFile(null)}
                          className="absolute inset-0 bg-black/50 opacity-0 group-hover/upload:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold cursor-pointer border-none"
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <ImageIcon size={20} className="text-content-subtle dark:text-content-muted" />
                    )}
                  </div>
                  <label className="flex-1 flex flex-col items-center justify-center border border-dashed border-line/80 dark:border-line/60 rounded-2xl py-3 px-4 hover:border-accent/20 hover:bg-accent-soft/10 transition-all duration-200 cursor-pointer select-none">
                    <Upload size={14} className="text-accent mb-1" />
                    <span className="text-xs font-medium text-content">Choose Image</span>
                    <span className="mt-0.5 text-[10px] text-content-subtle">PNG, JPG or WEBP</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onloadend = () => setUploadFile(reader.result as string);
                          reader.readAsDataURL(file);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <Input name="name" label="Product Name" required requiredMark placeholder="e.g. My Product" />
              
              <div className="grid grid-cols-2 gap-3">
                <Input name="brand" label="Brand" placeholder="e.g. Apex Tech" />
                <Input name="external_id" label="External ID" placeholder="Your internal ID" />
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-baseline gap-0.5">
                    <label htmlFor="create-product-category" className="label">Category</label>
                    <span aria-hidden="true" className="text-rose-600 dark:text-rose-400">*</span>
                  </div>
                  <select
                    id="create-product-category"
                    name="category"
                    required
                    className="input w-full bg-surface dark:bg-surface/50"
                  >
                    <option value="">Select category…</option>
                    {categoryHints.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <Input name="subcategory" label="Subcategory" placeholder="Optional" />
              </div>
            </form>
          ),
        }}
      />

      {/* ── Confirm Delete All Dialog ── */}
      <ConfirmDialog
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        title="Delete All Products"
        tone="danger"
        loading={deleteAllMutation.isPending}
        confirmLabel="Delete Everything"
        message={
          <div className="space-y-2 text-sm text-content-muted dark:text-content-subtle">
            <p>
              Are you sure you want to delete all <strong>{products.length}</strong> products in the{" "}
              <strong>{displayName}</strong> catalogue?
            </p>
            <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
              This will also permanently delete all associated SKUs. This action cannot be undone.
            </p>
          </div>
        }
        onConfirm={() => deleteAllMutation.mutate()}
      />

      {/* ── Confirm Delete Selected Dialog ── */}
      <ConfirmDialog
        open={confirmDeleteSelected}
        onClose={() => setConfirmDeleteSelected(false)}
        title="Delete Selected Products"
        tone="danger"
        loading={deleteSelectedMutation.isPending}
        confirmLabel={`Delete ${selectedIds.size} Product${selectedIds.size !== 1 ? "s" : ""}`}
        message={
          <div className="space-y-2 text-sm text-content-muted dark:text-content-subtle">
            <p>
              Are you sure you want to delete the <strong>{selectedIds.size}</strong> selected products?
            </p>
            <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
              Any child SKUs belonging to these products will also be deleted. This action cannot be undone.
            </p>
          </div>
        }
        onConfirm={() => deleteSelectedMutation.mutate()}
      />
    </div>
  );
};
