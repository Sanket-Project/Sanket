import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Package, Search, Upload, Image as ImageIcon, FileSpreadsheet } from "lucide-react";
import toast from "react-hot-toast";
import { productsApi, type ProductCreateBody } from "@/api/products";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Table, type Column } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { PageLoader } from "@/components/ui/Spinner";
import { ImportModal } from "@/components/ui/ImportModal";
import { fmtDate, fmtRelative } from "@/utils/format";
import type { Product, ProductStatus } from "@/types/api";
import { useProductImagesStore, getProductImage } from "@/stores/productImages";
import { useIndustryStore } from "@/stores/industry";
import {
  parseFile,
  validateProductRows,
  downloadProductTemplate,
  PRODUCT_REQUIRED_COLUMNS,
  PRODUCT_ALL_COLUMNS,
} from "@/utils/csvImport";

const statusVariant: Record<ProductStatus, "success" | "warning" | "danger" | "info" | "default"> = {
  active: "success",
  seasonal: "info",
  clearance: "warning",
  pre_launch: "info",
  discontinued: "danger",
};

export const ProductsPage = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<string | null>(null);
  const qc = useQueryClient();
  const { images, uploadImage } = useProductImagesStore();
  const activeIndustry = useIndustryStore((s) => s.activeIndustry);

  const { data, isLoading } = useQuery({
    queryKey: ["products", "list"],
    queryFn: () => productsApi.list(100, 0),
  });

  const create = useMutation({
    mutationFn: (body: ProductCreateBody) => productsApi.create(body),
    onSuccess: (newProduct) => {
      toast.success("Product created");
      if (uploadFile && newProduct?.id) {
        uploadImage(newProduct.id, uploadFile);
      }
      qc.invalidateQueries({ queryKey: ["products"] });
      setOpen(false);
      setUploadFile(null); // Reset file selection
    },
    onError: () => {
      toast.error("Failed to create product");
    },
  });

  if (isLoading) return <PageLoader />;
  const filtered =
    data?.filter(
      (p) =>
        !query ||
        p.name.toLowerCase().includes(query.toLowerCase()) ||
        p.category.toLowerCase().includes(query.toLowerCase()),
    ) ?? [];

  const columns: Column<Product>[] = [
    {
      key: "name",
      header: "Product",
      render: (p) => {
        const imgUrl = getProductImage(p.id, p.industry || activeIndustry, images);
        return (
          <div className="flex items-center gap-3 group">
            <div className="h-10 w-10 rounded-xl overflow-hidden bg-slate-50 border border-slate-200/60 shadow-sm shrink-0 transition-all duration-300 group-hover:scale-105 group-hover:shadow-md">
              <img src={imgUrl} alt={p.name} className="h-full w-full object-cover" />
            </div>
            <div>
              <div className="font-semibold text-slate-800 transition-colors duration-250 group-hover:text-violet-700">{p.name}</div>
              <div className="text-xs text-slate-400 mt-0.5 font-medium">
                {p.brand ?? "—"} · {p.external_id ?? "no external id"}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: "category",
      header: "Category",
      render: (p) => (
        <div>
          <div className="text-slate-700">{p.category}</div>
          {p.subcategory && (
            <div className="text-xs text-slate-400">{p.subcategory}</div>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <Badge variant={statusVariant[p.status]}>{p.status}</Badge>,
    },
    {
      key: "updated",
      header: "Updated",
      render: (p) => (
        <span title={fmtDate(p.updated_at)} className="text-slate-500">
          {fmtRelative(p.updated_at)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between animate-fade-in stagger-1">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-800">Products</h1>
          <p className="text-slate-500 mt-1">
            Product catalog scoped to the active industry workspace
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            icon={<FileSpreadsheet size={15} />}
            onClick={() => setImportOpen(true)}
          >
            Import CSV / Excel
          </Button>
          <Button icon={<Plus size={15} />} onClick={() => setOpen(true)}>
            New product
          </Button>
        </div>
      </div>

      <Card padding="sm" className="animate-fade-in stagger-2">
        <Input
          icon={<Search size={15} />}
          placeholder="Search by name or category…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </Card>

      <Card padding="sm" className="animate-fade-in stagger-3">
        <Table
          data={filtered}
          columns={columns}
          rowKey={(p) => p.id}
          onRowClick={(p) => navigate(`/workspace/products/${p.id}`)}
          empty={
            <div className="space-y-2">
              <Package size={28} className="mx-auto text-slate-400" />
              <div className="text-slate-500">No products yet — create your first one.</div>
            </div>
          }
        />
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Create product"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={create.isPending}
              onClick={() => {
                const form = document.getElementById("create-product-form") as HTMLFormElement;
                form?.requestSubmit();
              }}
            >
              Create
            </Button>
          </>
        }
      >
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
          {/* Custom Image Upload Area */}
          <div className="space-y-2">
            <span className="label">Product Catalog Image</span>
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl border border-slate-200 overflow-hidden bg-slate-50 flex items-center justify-center shadow-inner shrink-0 relative group/upload">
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
                  <ImageIcon size={20} className="text-slate-300" />
                )}
              </div>
              <label className="flex-1 flex flex-col items-center justify-center border border-dashed border-slate-200/80 rounded-2xl py-3 px-4 hover:border-violet-400 hover:bg-violet-50/10 transition-all duration-200 cursor-pointer select-none">
                <Upload size={14} className="text-violet-500 mb-1" />
                <span className="text-xs font-bold text-slate-700">Choose Image File</span>
                <span className="text-[10px] text-slate-400 mt-0.5 font-medium">PNG, JPG or WEBP</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => {
                        setUploadFile(reader.result as string);
                      };
                      reader.readAsDataURL(file);
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <Input name="name" label="Name" required />
          <div className="grid grid-cols-2 gap-3">
            <Input name="brand" label="Brand" />
            <Input name="external_id" label="External ID" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input name="category" label="Category" required />
            <Input name="subcategory" label="Subcategory" />
          </div>
        </form>
      </Modal>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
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
      />
    </div>
  );
};
