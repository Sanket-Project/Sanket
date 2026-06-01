import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Tag, Layers, Activity, Camera, Trash2 } from "lucide-react";
import { productsApi } from "@/api/products";
import { skusApi } from "@/api/skus";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PageLoader } from "@/components/ui/Spinner";
import { Table, type Column } from "@/components/ui/Table";
import { fmtDate, fmtNumber } from "@/utils/format";
import type { Sku } from "@/types/api";
import { useProductImagesStore, getProductImage } from "@/stores/productImages";
import toast from "react-hot-toast";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";

export const ProductDetailPage = () => {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { formatPrice } = useFormattedCurrency();

  const { data: product, isLoading } = useQuery({
    queryKey: ["product", id],
    queryFn: () => productsApi.get(id),
    enabled: !!id,
  });

  const { data: allSkus } = useQuery({
    queryKey: ["skus", "list"],
    queryFn: () => skusApi.list({ limit: 500, active_only: false }),
  });

  if (isLoading || !product) return <PageLoader />;

  const { images, uploadImage, removeImage } = useProductImagesStore();
  const imgUrl = getProductImage(product.id, product.industry, images);

  const skus = (allSkus ?? []).filter((s) => s.product_id === product.id);

  const skuCols: Column<Sku>[] = [
    {
      key: "code",
      header: "SKU Code",
      render: (s) => (
        <Link
          to={`/workspace/skus/${s.id}`}
          className="font-mono text-xs text-accent-primary hover:underline"
        >
          {s.sku_code}
        </Link>
      ),
    },
    { key: "desc", header: "Description", render: (s) => s.description ?? "—" },
    {
      key: "price",
      header: "Price",
      align: "right",
      render: (s) => formatPrice(s.unit_price, s.currency),
    },
    {
      key: "safety",
      header: "Safety stock",
      align: "right",
      render: (s) => fmtNumber(s.safety_stock),
    },
    {
      key: "active",
      header: "Status",
      render: (s) =>
        s.is_active ? <Badge variant="success">Active</Badge> : <Badge>Inactive</Badge>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          to="/workspace/products"
          className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-slate-700"
        >
          <ArrowLeft size={14} /> Back to products
        </Link>
        <Button variant="secondary" size="sm" icon={<Pencil size={13} />}>
          Edit
        </Button>
      </div>

      <Card padding="lg" className="overflow-hidden relative">
        <div className="flex flex-col md:flex-row gap-6 items-start md:items-center">
          {/* Left Side: Premium Image Container with Upload Overlay */}
          <div className="relative h-32 w-32 md:h-40 md:w-40 rounded-2xl overflow-hidden bg-slate-50 border border-slate-200/80 shadow-md group shrink-0">
            <img src={imgUrl} alt={product.name} className="h-full w-full object-cover transition-all duration-550 group-hover:scale-105" />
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
                      uploadImage(product.id, reader.result as string);
                      toast.success("Product image updated!");
                    };
                    reader.readAsDataURL(file);
                  }
                }}
                className="hidden"
              />
            </label>
            {images[product.id] && (
              <button
                type="button"
                onClick={() => {
                  removeImage(product.id);
                  toast.success("Custom image removed!");
                }}
                className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 hover:bg-rose-600/90 text-white transition cursor-pointer border-none shadow-sm flex items-center justify-center"
                title="Remove custom image"
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>

          {/* Right Side: Metadata information */}
          <div className="flex-1 space-y-2">
            <Badge variant="info" className="capitalize">
              {product.industry}
            </Badge>
            <h1 className="text-3xl font-bold tracking-tight text-slate-800">{product.name}</h1>
            <div className="text-slate-500 font-medium">
              {product.brand ?? "—"} · {product.category}
              {product.subcategory && ` › ${product.subcategory}`}
            </div>
            <div className="flex flex-wrap gap-2 pt-1.5">
              <Badge>{product.status}</Badge>
              {product.external_id && (
                <Badge>
                  <Tag size={11} /> {product.external_id}
                </Badge>
              )}
            </div>
          </div>

          {/* Far Right: Creation stats */}
          <div className="text-left md:text-right text-xs text-slate-400 space-y-1 self-start md:self-center shrink-0">
            <div>Created {fmtDate(product.created_at)}</div>
            <div>Updated {fmtDate(product.updated_at)}</div>
            <div className="font-mono text-[10px] bg-slate-100/60 rounded px-2 py-0.5 mt-1 border border-slate-200/50 inline-block text-slate-600 font-medium">{product.id}</div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2" padding="sm" title={`${skus.length} SKUs`}>
          <Table
            data={skus}
            columns={skuCols}
            rowKey={(s) => s.id}
            onRowClick={(s) => navigate(`/workspace/skus/${s.id}`)}
            empty={
              <div className="space-y-2">
                <Layers size={28} className="mx-auto text-slate-400" />
                <div className="text-slate-500">No SKUs under this product yet.</div>
              </div>
            }
          />
        </Card>

        <Card title="Attributes" action={<Activity size={16} className="text-slate-400" />}>
          {Object.keys(product.attributes).length === 0 ? (
            <div className="text-slate-400 text-sm">No attributes set.</div>
          ) : (
            <dl className="space-y-3 text-sm">
              {Object.entries(product.attributes).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 py-1 border-b border-slate-100 last:border-0">
                  <dt className="text-slate-500 capitalize">{k.replace(/_/g, " ")}</dt>
                  <dd className="text-slate-700 text-right truncate max-w-[60%] font-medium">
                    {typeof v === "object" ? JSON.stringify(v) : String(v)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      </div>
    </div>
  );
};
