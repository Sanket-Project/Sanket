import clsx from "clsx";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "@/components/ui/icons";
import { sparklinePaths } from "@/utils/salesComparison";

interface Props {
  label: string;
  value: ReactNode;
  /** Fractional change (0.087 = 8.7%); null or omitted when there is nothing honest to compare with. */
  change?: number | null;
  changeLabel: string;
  /** Shown instead of a change when `change` is missing, so the gap is explained, not hidden. */
  unavailable?: string;
  points?: (number | null)[];
  note?: ReactNode;
}

const SPARK = { width: 100, height: 40, pad: 4 };

/** A headline figure with how it moved and the shape of the series behind it. */
export const KpiTrendCard = ({ label, value, change, changeLabel, unavailable = "No comparison yet", points, note }: Props) => {
  const spark = points ? sparklinePaths(points, SPARK) : null;
  const moved = change != null && change !== 0;
  const up = (change ?? 0) > 0;
  const percent = change == null ? "" : `${(Math.abs(change) * 100).toFixed(1)}%`;
  return (
    <div role="group" aria-label={label} className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <p className="t-label">{label}</p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="min-w-0 break-words font-heading text-2xl font-semibold tracking-tight text-content">{value}</p>
        {spark && <svg data-testid="sparkline" aria-hidden="true" viewBox={`0 0 ${SPARK.width} ${SPARK.height}`} preserveAspectRatio="none" className="h-9 w-20 shrink-0">
          <path d={spark.area} fill="var(--chart-area)" opacity="0.2" />
          <path d={spark.line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>}
      </div>
      {note && <p className="mt-1 text-xs text-content-muted">{note}</p>}
      <div className="mt-3">
        {change == null
          ? <p className="text-xs text-content-muted">{unavailable}</p>
          : <p className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-content-muted">
              {moved
                ? <span className={clsx("inline-flex items-center gap-0.5 font-semibold", up ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                    {up ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
                    <span className="sr-only">{up ? "Up " : "Down "}</span>{percent}
                  </span>
                : <span className="font-semibold text-content">No change</span>}
              {" "}<span>{changeLabel}</span>
            </p>}
      </div>
    </div>
  );
};
