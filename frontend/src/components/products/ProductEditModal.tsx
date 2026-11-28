import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { productsApi } from "@/api/products";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { getErrorMessage } from "@/utils/errors";
import type { Product, ProductStatus } from "@/types/api";

const STATUSES: { value: ProductStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "seasonal", label: "Seasonal" },
  { value: "clearance", label: "Clearance" },
  { value: "pre_launch", label: "Pre-launch" },
  { value: "discontinued", label: "Discontinued" },
];

/** Edit a product's name, category, brand and status. */
export function ProductEditModal({ product, open, onClose }: { product: Product; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: product.name,
    category: product.category,
    subcategory: product.subcategory ?? "",
    brand: product.brand ?? "",
    status: product.status,
  });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => productsApi.update(product.id, {
      name: form.name.trim(),
      category: form.category.trim(),
      subcategory: form.subcategory.trim() || undefined,
      brand: form.brand.trim() || undefined,
      status: form.status,
    }),
    onSuccess: () => {
      toast.success("Product saved");
      qc.invalidateQueries({ queryKey: ["product", product.id] });
      qc.invalidateQueries({ queryKey: ["products"] });
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Could not save this product")),
  });
  const ready = Boolean(form.name.trim() && form.category.trim());
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit product"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.isPending} disabled={!ready} onClick={() => { setError(null); save.mutate(); }}>Save</Button>
      </>}
    >
      <div className="space-y-3">
        <Input label="Name" required requiredMark value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Category" required requiredMark value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          <Input label="Subcategory" value={form.subcategory} onChange={(e) => setForm({ ...form, subcategory: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          <div>
            <label htmlFor="edit-product-status" className="label">Status</label>
            <select
              id="edit-product-status"
              className="input w-full"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as ProductStatus })}
            >
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
    </Modal>
  );
}
