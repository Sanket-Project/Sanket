import { useState, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Play,
  Camera,
  Trash2,
  Clock,
  ShieldCheck,
  DollarSign,
  TrendingUp,
  RefreshCw,
  Tag,
  Layers,
} from "@/components/ui/icons";
import clsx from "clsx";
import toast from "react-hot-toast";
import { skusApi } from "@/api/skus";
import { forecastsApi } from "@/api/forecasts";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Section } from "@/components/ui/Section";
import { MetricTile } from "@/components/ui/MetricTile";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { ChartFrame, ChartLegend } from "@/components/charts/kit";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { industryDisplay } from "@/utils/colors";
import { fmtDate, fmtNumber } from "@/utils/format";
import { getErrorMessage } from "@/utils/errors";
import { marginPct } from "@/utils/skuMetrics";
import type { ForecastRow, IndustryCode } from "@/types/api";
import { useProductImagesStore, getProductImage } from "@/stores/productImages";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { productsApi } from "@/api/products";
import { useAuthStore } from "@/stores/auth";
import { styleNoun } from "@/utils/catalog";
import { SkuBuyingDetails } from "@/components/products/SkuBuyingDetails";
import { StylePickerModal } from "@/components/products/StylePickerModal";

// ─────────────────────────────────────────────────────────────────────────────
// Horizon presets (reuse from Forecasts page pattern)
// ─────────────────────────────────────────────────────────────────────────────
const HORIZON_PRESETS: Record<IndustryCode, { label: string; weeks: number; recommended?: boolean }[]> = {
  agrocenter: [{ label: "8w", weeks: 8 }, { label: "26w", weeks: 26, recommended: true }, { label: "52w", weeks: 52 }],
  electronics: [{ label: "8w", weeks: 8 }, { label: "12w", weeks: 12, recommended: true }, { label: "26w", weeks: 26 }],
  fashion: [{ label: "4w", weeks: 4 }, { label: "8w", weeks: 8 }, { label: "12w", weeks: 12, recommended: true }],
  pharma: [{ label: "13w", weeks: 13 }, { label: "26w", weeks: 26 }, { label: "52w", weeks: 52, recommended: true }],
  hardware: [{ label: "8w", weeks: 8 }, { label: "16w", weeks: 16, recommended: true }, { label: "26w", weeks: 26 }],
};

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
export const SkuDetailPage = () => {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { formatPrice, conversionNote } = useFormattedCurrency();
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const industry = useWorkspaceIndustry();
  const displayName = industryDisplay[industry];
  const presets = HORIZON_PRESETS[industry];
  const defaultHorizon = presets.find((p) => p.recommended)?.weeks ?? 12;

  const [horizon, setHorizon] = useState(defaultHorizon);
  const [forecastRows, setForecastRows] = useState<ForecastRow[] | null>(null);

  const { data: sku, isLoading, isError, refetch } = useQuery({
    queryKey: ["sku", id],
    queryFn: () => skusApi.get(id),
    enabled: !!id,
  });
  const readOnly = useAuthStore((s) => s.role === "viewer");
  const [changingStyle, setChangingStyle] = useState(false);
  const parent = useQuery({
    queryKey: ["product", sku?.product_id],
    queryFn: () => productsApi.get(sku!.product_id),
    enabled: !!sku?.product_id,
  });

  const toggle = useMutation({
    mutationFn: (active: boolean) => skusApi.update(id, { is_active: active }),
    onSuccess: () => {
      toast.success("SKU updated");
      qc.invalidateQueries({ queryKey: ["sku", id] });
      qc.invalidateQueries({ queryKey: ["skus"] });
    },
  });

  const remove = useMutation({
    mutationFn: () => skusApi.remove(id),
    onSuccess: () => {
      toast.success("SKU deleted");
      qc.invalidateQueries({ queryKey: ["skus"] });
      navigate("/workspace/skus");
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, "Could not delete this SKU"));
      setConfirmDelete(false);
    },
  });

  const runForecast = useMutation({
    mutationFn: () => forecastsApi.generate({ horizon }),
    onSuccess: (r) => {
      const rows = r.rows.filter((row) => row.sku_id === id || (sku && row.sku_id === sku.sku_code));
      if (rows.length > 0) {
        setForecastRows(rows);
        toast.success(`${rows.length} forecast points generated`);
      } else {
        setForecastRows([]);
        toast.error("No forecast data generated for this SKU.");
      }
    },
    onError: () => {
      setForecastRows([]);
      toast.error("Failed to generate forecast.");
    },
  });

  // Auto-generate forecast on mount and when SKU or horizon changes
  const generateForecast = runForecast.mutate;
  useEffect(() => {
    if (sku) {
      generateForecast();
    }
  }, [sku, horizon, generateForecast]);

  const { images, uploadImage, removeImage } = useProductImagesStore();

  // Before the record is known, the page still names itself and offers the way back.
  const fallbackHeader = (
    <div className="space-y-4">
      <Link to="/workspace/skus" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content">
        <ArrowLeft size={14} aria-hidden="true" /> Back to SKUs
      </Link>
      <PageHeader title="SKU details" />
    </div>
  );
  if (isLoading) return <div className="space-y-6">{fallbackHeader}<LoadingState variant="card" label="Loading SKU" /></div>;
  if (isError || !sku) {
    return <div className="space-y-6">{fallbackHeader}<div className="rounded-2xl surface-glass"><ErrorState title="This SKU could not be loaded" retryLabel="Retry SKU" onRetry={() => void refetch()} /></div></div>;
  }

  const imgUrl = getProductImage(
    sku.id,
    sku.industry,
    images,
    [sku.sku_code, sku.description].filter(Boolean).join(" "),
  );
  const margin = marginPct(sku);
  // An unknown lead time is neither short nor long.
  const leadTone = sku.lead_time_days == null ? "default" : sku.lead_time_days > 45 ? "danger" : sku.lead_time_days > 25 ? "warning" : "success";
  const leadHint = sku.lead_time_days == null ? undefined : sku.lead_time_days > 45 ? "Long lead time" : sku.lead_time_days > 25 ? "Moderate lead time" : "Short lead time";
  const marginTone = margin == null ? "default" : margin >= 40 ? "success" : margin >= 20 ? "warning" : "danger";
  const chartState = runForecast.isPending && !forecastRows ? "loading" : forecastRows && forecastRows.length > 0 ? "ready" : "empty";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/workspace/skus" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content">
          <ArrowLeft size={14} aria-hidden="true" /> Back to SKUs
        </Link>
        <div className="flex items-center gap-2">
          <Button variant={sku.is_active ? "secondary" : "primary"} size="sm" loading={toggle.isPending} onClick={() => toggle.mutate(!sku.is_active)}>
            {sku.is_active ? "Deactivate" : "Activate"}
          </Button>
          <Button variant="danger" size="sm" icon={<Trash2 size={13} aria-hidden="true" />} onClick={() => setConfirmDelete(true)}>Delete</Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this SKU?"
        confirmLabel="Delete SKU"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirmDelete(false)}
        message={
          <>
            <p>
              Permanently delete <strong className="font-mono">{sku.sku_code}</strong>? This
              removes it from the catalogue and forecasting. Historical sales records are kept.
            </p>
            <p className="mt-2 text-xs text-content-subtle">This action cannot be undone.</p>
          </>
        }
      />

      <header className="flex flex-col gap-6 rounded-2xl surface-glass p-6 md:flex-row md:items-start">
        <div className="group relative h-36 w-36 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface-2">
          <img src={imgUrl} alt={sku.sku_code} className="h-full w-full object-cover" />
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
                  reader.onloadend = () => { uploadImage(sku.id, reader.result as string); toast.success("Image updated!"); };
                  reader.readAsDataURL(file);
                }
              }}
            />
          </label>
          {images[sku.id] && (
            <button type="button" aria-label="Remove photo" onClick={() => { removeImage(sku.id); toast.success("Image removed"); }}
              className="focus-ring absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg bg-black/60 text-white hover:bg-rose-600">
              <Trash2 size={12} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-medium text-accent">
            {displayName}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-[11px] text-content-muted">
              <span aria-hidden="true" className={clsx("h-1.5 w-1.5 rounded-full", sku.is_active ? "bg-emerald-500" : "bg-surface-3")} />
              {sku.is_active ? "Active" : "Inactive"}
            </span>
          </p>
          <h1 className="t-page font-mono">{sku.sku_code}</h1>
          <p className="t-body mt-1">{sku.description ?? "No description"}</p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-content-subtle">
            {sku.gtin && <div><dt className="inline">GTIN </dt><dd className="inline font-mono text-content-muted">{sku.gtin}</dd></div>}
            {sku.external_id && <div><dt className="inline">External ID </dt><dd className="inline font-mono text-content-muted">{sku.external_id}</dd></div>}
            <div>
              <dt className="inline capitalize">{styleNoun(industry)} </dt>
              <dd className="inline">
                {parent.data
                  ? <Link to={`/workspace/products/${parent.data.id}`} className="text-accent underline">{parent.data.name}</Link>
                  : "—"}
                {!readOnly && (
                  <button type="button" className="focus-ring ml-2 rounded text-accent underline" onClick={() => setChangingStyle(true)}>Change…</button>
                )}
              </dd>
            </div>
            <div><dt className="inline">Created </dt><dd className="inline text-content-muted">{fmtDate(sku.created_at)}</dd></div>
            <div><dt className="inline">Updated </dt><dd className="inline text-content-muted">{fmtDate(sku.updated_at)}</dd></div>
          </dl>
        </div>
      </header>

      <Section title="Key figures" divider={false}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <MetricTile label="Unit cost" provenance="recorded" value={sku.unit_cost == null ? null : formatPrice(sku.unit_cost, sku.currency)} hint={conversionNote(sku.currency) ?? `Currency: ${sku.currency}`} unavailableReason="No unit cost recorded" icon={<DollarSign size={16} aria-hidden="true" />} />
          <MetricTile label="Selling price" provenance="recorded" value={sku.unit_price == null ? null : formatPrice(sku.unit_price, sku.currency)} unavailableReason="No selling price recorded" icon={<Tag size={16} aria-hidden="true" />} />
          <MetricTile label="Gross margin" provenance="recorded" value={margin == null ? null : margin.toFixed(1)} unit="%" tone={marginTone} hint="(Price − cost) / price" unavailableReason="Needs a price and a cost" icon={<TrendingUp size={16} aria-hidden="true" />} />
          <MetricTile label="Lead time" provenance="recorded" value={sku.lead_time_days} unit="days" tone={leadTone} hint={leadHint} unavailableReason="No lead time recorded" icon={<Clock size={16} aria-hidden="true" />} />
          <MetricTile label="Min. order qty" provenance="recorded" value={fmtNumber(sku.moq)} hint="Per purchase order" icon={<Layers size={16} aria-hidden="true" />} />
          <MetricTile label="Safety stock" provenance="recorded" value={sku.safety_stock == null ? null : fmtNumber(sku.safety_stock)} unit="units" unavailableReason="Not set" icon={<ShieldCheck size={16} aria-hidden="true" />} />
          <MetricTile label="Reorder point" provenance="recorded" value={sku.reorder_point == null ? null : fmtNumber(sku.reorder_point)} unit="units" unavailableReason="Not set" icon={<RefreshCw size={16} aria-hidden="true" />} />
        </div>
      </Section>

      <SkuBuyingDetails sku={sku} readOnly={readOnly} />
      {changingStyle && (
        <StylePickerModal skuId={sku.id} currentProductId={sku.product_id} open onClose={() => setChangingStyle(false)} />
      )}

      <Section
        title="Demand forecast for this SKU"
        description="Latest forecast run for this SKU. The band is the model's 80% interval; its coverage has not been validated."
        actions={<>
          <SegmentedControl label="Forecast horizon" size="sm" value={String(horizon)} onChange={(v) => setHorizon(Number(v))}
            options={presets.map(({ label, weeks, recommended }) => ({ value: String(weeks), label: recommended ? `${label} · recommended` : label }))} />
          <Button size="sm" icon={<Play size={13} aria-hidden="true" />} loading={runForecast.isPending} onClick={() => runForecast.mutate()}>
            {runForecast.isPending ? "Generating…" : "Run Forecast"}
          </Button>
        </>}
      >
        <ChartFrame title="Expected demand" description="Units per week" height={260} state={chartState}
          emptyTitle="No forecast yet" emptyReason="Choose a horizon and run a forecast to see this SKU's expected demand."
          legend={<ChartLegend items={[{ label: "Expected", color: "var(--chart-forecast)", style: "dashed" }, { label: "80% model interval", color: "var(--chart-forecast)", style: "band" }]} />}>
          {forecastRows && forecastRows.length > 0 && <ForecastChart rows={forecastRows} unitLabel="units / week" height={260} />}
        </ChartFrame>
      </Section>

      {Object.keys(sku.attributes).length > 0 && (
        <Section title="SKU attributes">
          <dl className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2 md:grid-cols-3">
            {Object.entries(sku.attributes).map(([k, v]) => (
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
