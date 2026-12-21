// src/components/charts/kit/ChartStats.tsx
import type { ReactNode } from "react";

export type ChartStat = { label: ReactNode; value: ReactNode; note?: ReactNode };

/** The figures that explain a chart, readable without hovering. */
export const ChartStats = ({ items }: { items: ChartStat[] }) => (
  <dl className="flex flex-wrap gap-x-8 gap-y-3">
    {items.map((item, index) => (
      <div key={index} className="min-w-0">
        <dt className="text-xs text-content-muted">{item.label}</dt>
        <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-content">{item.value}</dd>
        {item.note && <dd className="mt-0.5 text-xs text-content-muted">{item.note}</dd>}
      </div>
    ))}
  </dl>
);
