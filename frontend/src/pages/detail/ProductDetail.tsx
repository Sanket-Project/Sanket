import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Camera,
  Trash2,
  Tag,
  Layers,
  ChevronRight,
  Package,
  CheckCircle2,
  Clock,
  Star,
  XCircle,
  ExternalLink,
  Sprout,
  Cpu,
  Shirt,
  Pill,
  Wrench,
  TrendingUp,
  ShieldCheck,
} from "@/components/ui/icons";
import clsx from "clsx";
import { productsApi } from "@/api/products";
import { skusApi } from "@/api/skus";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Section } from "@/components/ui/Section";
import { MetricTile } from "@/components/ui/MetricTile";
import { DataTable, type Column } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { fmtDate, fmtNumber, fmtRelative } from "@/utils/format";
import type { Sku, ProductStatus, IndustryCode } from "@/types/api";
import { useProductImagesStore, getProductImage } from "@/stores/productImages";
import toast from "react-hot-toast";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { getErrorMessage } from "@/utils/errors";
import { industryDisplay } from "@/utils/colors";
import { averageMargin, marginPct } from "@/utils/skuMetrics";
import { isCatchAll, styleNoun } from "@/utils/catalog";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { ProductEditModal } from "@/components/products/ProductEditModal";
import { AddVariantModal } from "@/components/products/AddVariantModal";

// ─────────────────────────────────────────────────────────────────────────────
// Status config
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_CONFIG: Record<ProductStatus, { label: string; cls: string; icon: React.ReactNode }> = {
  active: { label: "Active", cls: "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30", icon: <CheckCircle2 size={12} aria-hidden="true" /> },
  seasonal: { label: "Seasonal", cls: "text-sky-700 dark:text-sky-300 bg-sky-500/10 border-sky-500/30", icon: <Clock size={12} aria-hidden="true" /> },
  clearance: { label: "Clearance", cls: "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30", icon: <Tag size={12} aria-hidden="true" /> },
  pre_launch: { label: "Pre-Launch", cls: "text-accent bg-accent-soft border-accent/20", icon: <Star size={12} aria-hidden="true" /> },
  discontinued: { label: "Discontinued", cls: "text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30", icon: <XCircle size={12} aria-hidden="true" /> },
};

const INDUSTRY_ICONS: Record<IndustryCode, React.ReactNode> = {
  agrocenter: <Sprout size={14} aria-hidden="true" />,
  electronics: <Cpu size={14} aria-hidden="true" />,
  fashion: <Shirt size={14} aria-hidden="true" />,
  pharma: <Pill size={14} aria-hidden="true" />,
  hardware: <Wrench size={14} aria-hidden="true" />,
};

const leadTone = (days: number | null) => (days == null ? "default" : days > 45 ? "danger" : days > 25 ? "warning" : "success");

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
export const ProductDetailPage = () => {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { formatPrice } = useFormattedCurrency();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const readOnly = useAuthStore((s) => s.role === "viewer");
  const industry = useWorkspaceIndustry();

  const { data: product, isLoading, isError, refetch } = useQuery({
    queryKey: ["product", id],
    queryFn: () => productsApi.get(id),
    enabled: !!id,
  });

  const remove = useMutation({
    mutationFn: () => productsApi.remove(id),
    onSuccess: (res) => {
      toast.success(
        res.cascaded_skus > 0
          ? `Product and ${res.cascaded_skus} SKU${res.cascaded_skus !== 1 ? "s" : ""} deleted`
          : "Product deleted",
      );
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      navigate("/workspace/products");
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Could not delete this product"));
      setConfirmDelete(false);
    },
  });

  // Same cache entry as the SKU catalogue page; the whole catalogue, not its first page.
  const allSkusQuery = useQuery({ queryKey: ["skus", "list", "all"], queryFn: () => skusApi.listAll() });

  const { images, uploadImage, removeImage } = useProductImagesStore();

  // Before the record is known, the page still names itself and offers the way back.
  const fallbackHeader = (
    <div className="space-y-4">
      <Link to="/workspace/products" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content">
        <ArrowLeft size={14} aria-hidden="true" /> Back to Products
      </Link>
      <PageHeader title="Product details" />
    </div>
  );
  if (isLoading) return <div className="space-y-6">{fallbackHeader}<LoadingState variant="card" label="Loading product" /></div>;
  if (isError || !product) {
    return <div className="space-y-6">{fallbackHeader}<div className="rounded-2xl surface-glass"><ErrorState title="This product could not be loaded" retryLabel="Retry product" onRetry={() => void refetch()} /></div></div>;
  }

  const imgUrl = getProductImage(
    product.id,
    product.industry,
    images,
    [product.name, product.brand, product.category, product.subcategory].filter(Boolean).join(" "),
  );
  const skus = (allSkusQuery.data ?? []).filter((s) => s.product_id === product.id);
  const displayName = industryDisplay[product.industry];
  const status = STATUS_CONFIG[product.status];
  const industryIcon = INDUSTRY_ICONS[product.industry];
  // "Imported items" is a holding area, not a product: it is organized, not edited.
  const holding = isCatchAll(product);

  // Aggregates over SKUs that carry each value; a missing value is excluded, never counted as zero.
  const leads = skus.map((s) => s.lead_time_days).filter((d): d is number => d != null);
  const avgLeadTime = leads.length ? leads.reduce((a, b) => a + b, 0) / leads.length : null;
  const margin = averageMargin(skus);
  const safety = skus.map((s) => s.safety_stock).filter((v): v is number => v != null);

  const columns: Column<Sku>[] = [
    { key: "code", header: "SKU", rowHeader: true, priority: "primary", sortValue: (s) => s.sku_code, render: (s) => <span><span className="block font-mono text-xs font-medium text-content">{s.sku_code}</span>{s.description && <span className="block text-xs text-content-subtle">{s.description}</span>}</span> },
    { key: "status", header: "Status", render: (s) => (s.is_active ? "Active" : "Inactive") },
    { key: "price", header: "Price", align: "right", sortValue: (s) => s.unit_price, render: (s) => (s.unit_price != null ? formatPrice(Number(s.unit_price), s.currency) : "—") },
    { key: "margin", header: "Margin", align: "right", sortValue: (s) => marginPct(s), render: (s) => { const m = marginPct(s); return m == null ? "—" : `${m.toFixed(0)}%`; } },
    { key: "lead", header: "Lead time", align: "right", sortValue: (s) => s.lead_time_days, render: (s) => (s.lead_time_days != null ? `${s.lead_time_days}d` : "—") },
    { key: "safety", header: "Safety stock", align: "right", priority: "secondary", sortValue: (s) => s.safety_stock, render: (s) => fmtNumber(s.safety_stock) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/workspace/products" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content">
          <ArrowLeft size={14} aria-hidden="true" /> Back to Products
        </Link>
        <div className="flex items-center gap-2">
          {!readOnly && !holding && <>
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>Add variant</Button>
          </>}
          <Button variant="danger" size="sm" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDelete(true)}>Delete</Button>
        </div>
      </div>

      {holding && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <p>This holds items that aren't in a {styleNoun(industry)} yet.</p>
          <Link to="/workspace/products/organize" className="focus-ring rounded font-medium text-accent underline">
            Organize into {styleNoun(industry, true)}
          </Link>
        </div>
      )}
      {editing && <ProductEditModal product={product} open onClose={() => setEditing(false)} />}
      {adding && <AddVariantModal productId={product.id} open onClose={() => setAdding(false)} />}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this product?"
        confirmLabel="Delete product"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirmDelete(false)}
        message={
          <>
            <p>
              Permanently delete <strong>{product.name}</strong>?
              {skus.length > 0 && (
                <>
                  {" "}
                  This also deletes its{" "}
                  <strong>
                    {skus.length} linked SKU{skus.length !== 1 ? "s" : ""}
                  </strong>
                  .
                </>
              )}
            </p>
            <p className="mt-2 text-xs text-content-subtle">This action cannot be undone.</p>
          </>
        }
      />

      <header className="flex flex-col gap-6 rounded-2xl surface-glass p-6 md:flex-row md:items-start">
        <div className="group relative h-36 w-36 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface-2">
          <img src={imgUrl} alt={product.name} className="h-full w-full object-cover" />
          <label className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center bg-black/60 p-2 text-center text-white opacity-0 transition-opacity duration-fast ease-standard focus-within:opacity-100 group-hover:opacity-100">
            <Camera size={18} aria-hidden="true" className="mb-1" />
            <span className="text-[11px] font-medium">Change photo</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  const reader = new FileReader();
                  reader.onloadend = () => { uploadImage(product.id, reader.result as string); toast.success("Image updated!"); };
                  reader.readAsDataURL(file);
                }
              }}
            />
          </label>
          {images[product.id] && (
            <button type="button" aria-label="Remove photo" onClick={() => { removeImage(product.id); toast.success("Image removed"); }}
              className="focus-ring absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg bg-black/60 text-white hover:bg-rose-600">
              <Trash2 size={12} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-medium text-accent">
            {industryIcon} {displayName}
            <span className={clsx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", status.cls)}>{status.icon} {status.label}</span>
          </p>
          {product.brand && <p className="t-label">{product.brand}</p>}
          <h1 className="t-page">{product.name}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-content-muted">
            <Tag size={12} aria-hidden="true" />{product.category}
            {product.subcategory && <><ChevronRight size={12} aria-hidden="true" />{product.subcategory}</>}
          </p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-content-subtle">
            {product.external_id && <div><dt className="inline">External ID </dt><dd className="inline font-mono text-content-muted">{product.external_id}</dd></div>}
            <div><dt className="inline">Created </dt><dd className="inline text-content-muted">{fmtDate(product.created_at)}</dd></div>
            <div><dt className="inline">Updated </dt><dd className="inline text-content-muted">{fmtDate(product.updated_at)} · {fmtRelative(product.updated_at)}</dd></div>
          </dl>
        </div>
      </header>

      <Section
        title="SKUs under this product"
        description={allSkusQuery.isSuccess ? `${skus.length} SKU${skus.length === 1 ? "" : "s"}` : undefined}
        actions={<Button variant="secondary" size="sm" icon={<ExternalLink size={12} aria-hidden="true" />} onClick={() => navigate("/workspace/skus")}>View all SKUs</Button>}
      >
        {allSkusQuery.isPending ? (
          <LoadingState variant="table" label="Loading SKUs" />
        ) : allSkusQuery.isError ? (
          <ErrorState title="SKUs could not be loaded" message="This product may still have SKUs." retryLabel="Retry SKUs" onRetry={() => void allSkusQuery.refetch()} />
        ) : skus.length === 0 ? (
          <EmptyState icon={<Package size={22} aria-hidden="true" />} title="No SKUs yet" description="Add SKUs to this product to enable forecasting and inventory tracking." />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <MetricTile label="SKUs" provenance="recorded" value={skus.length} hint={`${skus.filter((s) => s.is_active).length} active`} icon={<Layers size={16} aria-hidden="true" />} />
              <MetricTile label="Average margin" provenance="recorded" value={margin.value == null ? null : margin.value.toFixed(1)} unit="%" hint={`${margin.priced} of ${skus.length} SKUs priced`} unavailableReason="No SKU has both a price and a cost" icon={<TrendingUp size={16} aria-hidden="true" />} />
              <MetricTile label="Average lead time" provenance="recorded" value={avgLeadTime == null ? null : Math.round(avgLeadTime)} unit="days" tone={leadTone(avgLeadTime)} hint={`${leads.length} of ${skus.length} SKUs have one`} unavailableReason="No SKU has a lead time" icon={<Clock size={16} aria-hidden="true" />} />
              <MetricTile label="Total safety stock" provenance="recorded" value={safety.length ? fmtNumber(safety.reduce((a, b) => a + b, 0)) : null} unit="units" hint={`${safety.length} of ${skus.length} SKUs set`} unavailableReason="No SKU has safety stock set" icon={<ShieldCheck size={16} aria-hidden="true" />} />
            </div>
            <DataTable data={skus} columns={columns} rowKey={(s) => s.id} caption="SKUs under this product" mobile="cards" onRowClick={(s) => navigate(`/workspace/skus/${s.id}`)} />
          </>
        )}
      </Section>

      {Object.keys(product.attributes).length > 0 && (
        <Section title="Product attributes">
          <dl className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2 md:grid-cols-3">
            {Object.entries(product.attributes).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-line py-2 text-sm">
                <dt className="capitalize text-content-muted">{k.replace(/_/g, " ")}</dt>
                <dd className="truncate text-right font-medium text-content">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </div>
  );
};
