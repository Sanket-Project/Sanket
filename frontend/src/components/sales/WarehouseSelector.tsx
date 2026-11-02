import type { BranchRow, LocationNoun } from "@/api/salesAnalytics";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";

const CHIP_LIMIT = 5;
export const pluralNoun = (noun: LocationNoun) => (noun === "warehouse" ? "warehouses" : noun === "store" ? "stores" : "locations");

/** Filters the whole page. Chips while they fit, then a dropdown. */
export function WarehouseSelector({ rows, value, onChange, noun }: { rows: BranchRow[]; value: string; onChange: (code: string) => void; noun: LocationNoun }) {
  const options = [{ value: "", label: `All ${pluralNoun(noun)}` }, ...rows.map((row) => ({ value: row.code, label: row.name }))];
  if (rows.length > CHIP_LIMIT) return <Select size="sm" className="w-64 max-w-full" aria-label="Show sales for" value={value} onChange={(event) => onChange(event.target.value)} options={options} />;
  return <SegmentedControl label="Show sales for" size="sm" value={value} onChange={onChange} options={options} />;
}
