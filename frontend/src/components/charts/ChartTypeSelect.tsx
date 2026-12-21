import { Select } from "@/components/ui/Select";
import type { ChartType } from "./useChartType";

const labels: Record<ChartType, string> = { line: "Line", area: "Area", bar: "Bar", pie: "Pie", donut: "Donut" };

export function ChartTypeSelect<T extends ChartType>({ label = "Chart type", value, onChange, types }: {
  label?: string; value: T; onChange: (value: T) => void; types: readonly T[];
}) {
  return <Select size="sm" aria-label={label} value={value} onChange={event => onChange(event.target.value as T)}
    options={types.map(type => ({ value: type, label: labels[type] }))} />;
}
