import { format, parseISO } from "date-fns";
import clsx from "clsx";
import type { WarehouseRow } from "@/api/inventory";

const units = (value: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
const skus = (count: number) => `${count} ${count === 1 ? "SKU needs" : "SKUs need"} stock`;

/** A card per warehouse. Pressing one uses the page's existing location filter. */
export function WarehouseCards({ rows, selected, onSelect }: { rows: WarehouseRow[]; selected: string; onSelect: (location: string) => void }) {
  return <section aria-label="Stock by warehouse" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {rows.map((row) => {
      const active = row.raw_names.includes(selected);
      return <button key={row.code} type="button" aria-pressed={active} onClick={() => onSelect(active ? "" : row.raw_names[0])}
        className={clsx("focus-ring rounded-xl border p-4 text-left transition-colors duration-fast ease-standard", active ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}>
        <span className="block text-sm font-medium text-content">{row.name}</span>
        <span className="mt-1 block font-heading text-2xl font-semibold tabular-nums text-content">{units(row.available_units)}</span>
        <span className="block text-xs text-content-muted">units available</span>
        <span className="mt-2 block text-xs text-content-muted">{skus(row.needs_stock)} · {row.overstocked} overstocked</span>
        <span className="block text-xs text-content-muted">{row.as_of ? `Updated ${format(parseISO(row.as_of), "d MMM")}` : "No update date"}</span>
      </button>;
    })}
  </section>;
}
