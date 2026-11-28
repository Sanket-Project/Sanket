import { useState, type ChangeEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { skusApi } from "@/api/skus";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { getErrorMessage } from "@/utils/errors";

const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

/** Add one colour/size variant (a SKU) under a product. */
export function AddVariantModal({ productId, open, onClose }: { productId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ sku_code: "", color: "", size: "", unit_price: "", unit_cost: "", lead_time_days: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });
  const create = useMutation({
    mutationFn: () => skusApi.create(productId, {
      sku_code: form.sku_code.trim(),
      unit_cost: num(form.unit_cost),
      unit_price: num(form.unit_price),
      lead_time_days: num(form.lead_time_days),
      attributes: {
        ...(form.color.trim() ? { color: form.color.trim() } : {}),
        ...(form.size.trim() ? { size: form.size.trim() } : {}),
      },
    }),
    onSuccess: () => {
      toast.success("Variant added");
      qc.invalidateQueries({ queryKey: ["skus"] });
      onClose();
    },
    // The server checks sizes against the industry's size list; its message names the problem.
    onError: (e) => setError(getErrorMessage(e, "Could not add this variant")),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add variant"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={create.isPending} disabled={!form.sku_code.trim()} onClick={() => { setError(null); create.mutate(); }}>Add variant</Button>
      </>}
    >
      <div className="space-y-3">
        <Input label="SKU code" required requiredMark value={form.sku_code} onChange={set("sku_code")} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Colour" value={form.color} onChange={set("color")} />
          <Input label="Size" value={form.size} onChange={set("size")} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Selling price" type="number" min={0} value={form.unit_price} onChange={set("unit_price")} />
          <Input label="Unit cost" type="number" min={0} value={form.unit_cost} onChange={set("unit_cost")} />
          <Input label="Lead time (days)" type="number" min={0} value={form.lead_time_days} onChange={set("lead_time_days")} />
        </div>
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
    </Modal>
  );
}
