import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { skusApi } from "@/api/skus";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";
import { getErrorMessage } from "@/utils/errors";
import type { Sku } from "@/types/api";

/** Each buying field with one plain line saying what it means. */
const FIELDS = [
  { key: "unit_cost", label: "Unit cost", hint: "What you pay for one piece." },
  { key: "unit_price", label: "Selling price", hint: "What a customer pays for one piece." },
  { key: "lead_time_days", label: "Lead time (days)", hint: "Days from placing an order to stock arriving." },
  { key: "moq", label: "MOQ", hint: "The smallest order your supplier accepts." },
  { key: "safety_stock", label: "Safety stock", hint: "Pieces kept aside so you don't run out while waiting for stock." },
  { key: "reorder_point", label: "Reorder point", hint: "When stock falls to this, it's time to order." },
] as const;
type NumKey = (typeof FIELDS)[number]["key"];

const text = (v: unknown) => (v == null ? "" : String(v));
/** The API sends decimals as "1850.0000"; show them the way people write them. */
const amount = (v: unknown) => (v == null || v === "" ? "" : String(Number(v)));
const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

export function SkuBuyingDetails({ sku, readOnly }: { sku: Sku; readOnly: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const initial = () => ({
    ...(Object.fromEntries(FIELDS.map((f) => [f.key, amount(sku[f.key])])) as Record<NumKey, string>),
    color: text(sku.attributes.color),
    size: text(sku.attributes.size),
    description: sku.description ?? "",
  });
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => skusApi.update(sku.id, {
      unit_cost: num(form.unit_cost),
      unit_price: num(form.unit_price),
      lead_time_days: num(form.lead_time_days),
      moq: num(form.moq),
      safety_stock: num(form.safety_stock),
      reorder_point: num(form.reorder_point),
      description: form.description.trim() || undefined,
      // Merged server-side: other stored attributes survive; null clears.
      attributes: { color: form.color.trim() || null, size: form.size.trim() || null },
    }),
    onSuccess: () => {
      toast.success("Buying details saved");
      qc.invalidateQueries({ queryKey: ["sku", sku.id] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      setEditing(false);
    },
    onError: (e) => setError(getErrorMessage(e, "Could not save buying details")),
  });

  return (
    <Section
      title="Buying details"
      description="Leave a number blank to keep the value already saved."
      actions={!readOnly && !editing && (
        <Button size="sm" variant="secondary" onClick={() => { setForm(initial()); setEditing(true); }}>Edit buying details</Button>
      )}
    >
      {editing ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <Input
                key={f.key}
                label={f.label}
                hint={f.hint}
                type="number"
                min={f.key === "moq" ? 1 : 0}
                value={form[f.key]}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              />
            ))}
            <Input label="Colour" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
            <Input label="Size" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
            <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending}>Save buying details</Button>
            <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-content-muted">Cost, price, lead time and order rules used for buy plans.</p>
      )}
    </Section>
  );
}
