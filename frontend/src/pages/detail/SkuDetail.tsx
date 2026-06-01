import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Play, Sparkles, Camera, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { skusApi } from "@/api/skus";
import { forecastsApi } from "@/api/forecasts";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PageLoader } from "@/components/ui/Spinner";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { useAuthStore } from "@/stores/auth";
import { useIndustryStore } from "@/stores/industry";
import { industryAccent } from "@/utils/colors";
import { fmtDate, fmtNumber } from "@/utils/format";
import type { ForecastResponse } from "@/types/api";
import { useProductImagesStore, getProductImage } from "@/stores/productImages";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";

export const SkuDetailPage = () => {
  const { id = "" } = useParams<{ id: string }>();
  const { formatPrice, activeCurrency } = useFormattedCurrency();
  const qc = useQueryClient();
  const tenantId = useAuthStore((s) => s.tenantId);
  const industry = useIndustryStore((s) => s.activeIndustry);
  const [horizon, setHorizon] = useState(26);
  const [result, setResult] = useState<ForecastResponse | null>(null);

  const { data: sku, isLoading } = useQuery({
    queryKey: ["sku", id],
    queryFn: () => skusApi.get(id),
    enabled: !!id,
  });

  const toggle = useMutation({
    mutationFn: (active: boolean) => skusApi.update(id, { is_active: active }),
    onSuccess: () => {
      toast.success("SKU updated");
      qc.invalidateQueries({ queryKey: ["sku", id] });
      qc.invalidateQueries({ queryKey: ["skus"] });
    },
  });

  const runForecast = useMutation({
    mutationFn: () =>
      forecastsApi.generate({
        tenant_id: tenantId!,
        industry,
        horizon,
      }),
    onSuccess: (r) => {
      setResult(r);
      const skuRows = r.rows.filter((row) => row.sku_id === id);
      if (skuRows.length === 0) {
        toast(`Forecast ready (${r.source}) — but no rows for this SKU`, {
          icon: "ℹ️",
        });
      } else {
        toast.success(`${skuRows.length} predictions generated (${r.source})`);
      }
    },
    onError: (e: { response?: { data?: { detail?: string } } }) => {
      toast.error(e?.response?.data?.detail ?? "Forecast failed");
    },
  });

  if (isLoading || !sku) return <PageLoader />;

  const { images, uploadImage, removeImage } = useProductImagesStore();
  const imgUrl = getProductImage(sku.id, sku.industry, images);

  const skuRows = result?.rows.filter((r) => r.sku_id === id) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          to="/workspace/skus"
          className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-slate-700"
        >
          <ArrowLeft size={14} /> Back to SKUs
        </Link>
        <Button
          variant={sku.is_active ? "secondary" : "primary"}
          size="sm"
          loading={toggle.isPending}
          onClick={() => toggle.mutate(!sku.is_active)}
        >
          {sku.is_active ? "Deactivate" : "Activate"}
        </Button>
      </div>

      <Card padding="lg" className="overflow-hidden relative">
        <div className="flex flex-col md:flex-row gap-6 items-start md:items-center">
          {/* Left Side: Premium Image Container with Upload Overlay */}
          <div className="relative h-32 w-32 md:h-40 md:w-40 rounded-2xl overflow-hidden bg-slate-50 border border-slate-200/80 shadow-md group shrink-0">
            <img src={imgUrl} alt={sku.sku_code} className="h-full w-full object-cover transition-all duration-550 group-hover:scale-105" />
            <label className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-all duration-300 cursor-pointer select-none text-center p-2">
              <Camera size={18} className="mb-1 text-violet-300" />
              <span className="text-[10px] font-bold tracking-wide uppercase">Change Photo</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onloadend = () => {
                      uploadImage(sku.id, reader.result as string);
                      toast.success("SKU image updated!");
                    };
                    reader.readAsDataURL(file);
                  }
                }}
                className="hidden"
              />
            </label>
            {images[sku.id] && (
              <button
                type="button"
                onClick={() => {
                  removeImage(sku.id);
                  toast.success("Custom image removed!");
                }}
                className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 hover:bg-rose-600/90 text-white transition cursor-pointer border-none shadow-sm flex items-center justify-center"
                title="Remove custom image"
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>

          {/* Right Side: Metadata info */}
          <div className="flex-1 space-y-2">
            <Badge variant="info" className="capitalize">{sku.industry}</Badge>
            <h1 className="text-3xl font-bold tracking-tight font-mono text-slate-800">{sku.sku_code}</h1>
            <div className="text-slate-500 font-medium">{sku.description ?? "—"}</div>
            <div className="flex flex-wrap gap-2 pt-1.5">
              {sku.is_active ? (
                <Badge variant="success">Active</Badge>
              ) : (
                <Badge>Inactive</Badge>
              )}
              {sku.gtin && <Badge>GTIN {sku.gtin}</Badge>}
              {sku.external_id && <Badge>ext: {sku.external_id}</Badge>}
            </div>
          </div>

          {/* Far Right: Creation stats */}
          <div className="text-left md:text-right text-xs text-slate-400 space-y-1 self-start md:self-center shrink-0">
            <div>Created {fmtDate(sku.created_at)}</div>
            <div>Updated {fmtDate(sku.updated_at)}</div>
            <div className="font-mono text-[10px] bg-slate-100/60 rounded px-2 py-0.5 mt-1 border border-slate-200/50 inline-block text-slate-600 font-medium">{sku.id}</div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Stat label="Unit Cost" value={formatPrice(sku.unit_cost, sku.currency)} />
        <Stat label="Unit Price" value={formatPrice(sku.unit_price, sku.currency)} />
        <Stat label="Lead Time" value={sku.lead_time_days ? `${sku.lead_time_days}d` : "—"} />
        <Stat label="MOQ" value={fmtNumber(sku.moq)} />
        <Stat label="Safety Stock" value={fmtNumber(sku.safety_stock)} />
        <Stat label="Reorder Point" value={fmtNumber(sku.reorder_point)} />
        <Stat label="Display Currency" value={activeCurrency} />
        <Stat
          label="Margin"
          value={
            sku.unit_cost != null && sku.unit_price != null && sku.unit_price > 0
              ? `${(((sku.unit_price - sku.unit_cost) / sku.unit_price) * 100).toFixed(1)}%`
              : "—"
          }
        />
      </div>

      <Card
        title="Forecast for this SKU"
        description="Runs ensemble model for the active industry workspace"
        action={
          <div className="flex items-center gap-2">
            <Input
              type="number"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
              className="!w-24 !py-1.5"
              min={1}
              max={104}
            />
            <Button
              icon={<Play size={13} />}
              size="sm"
              loading={runForecast.isPending}
              onClick={() => runForecast.mutate()}
            >
              Run
            </Button>
          </div>
        }
      >
        {skuRows.length > 0 ? (
          <>
            <div className="text-xs text-slate-400 mb-3">
              <Sparkles size={11} className="inline mr-1" />
              Source: <span className="text-slate-700 font-medium">{result?.source}</span> · context:{" "}
              {result?.context_source}
            </div>
            <ForecastChart
              rows={skuRows}
              accent={industryAccent[industry]}
              height={320}
            />
          </>
        ) : (
          <div className="py-12 text-center text-slate-400">
            {runForecast.isPending
              ? "Generating…"
              : "Press Run to generate a forecast for this SKU."}
          </div>
        )}
      </Card>

      <Card title="Attributes">
        {Object.keys(sku.attributes).length === 0 ? (
          <div className="text-slate-400 text-sm">No attributes set.</div>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 text-sm">
            {Object.entries(sku.attributes).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-slate-500 capitalize">{k.replace(/_/g, " ")}</dt>
                <dd className="text-slate-700 font-medium truncate max-w-[60%]">
                  {typeof v === "object" ? JSON.stringify(v) : String(v)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Card>
    </div>
  );
};

const Stat = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <Card padding="sm">
    <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">{label}</div>
    <div className="text-xl font-semibold mt-1 text-slate-800">{value}</div>
  </Card>
);
