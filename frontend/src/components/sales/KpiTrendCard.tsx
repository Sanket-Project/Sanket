import clsx from "clsx";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "@/components/ui/icons";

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
  icon?: ReactNode;
  /** Inside an overview card: a tinted panel, not a card of its own (cards do not nest). */
  bare?: boolean;
}

const tint = (color: string) => `color-mix(in srgb, ${color} 12%, transparent)`;

/** A headline figure with how it moved and the shape of the series behind it. */
export const KpiTrendCard = ({ label, value, change, changeLabel, unavailable = "No comparison yet", note, icon, bare }: Props) => {
  const moved = change != null && change !== 0;
  const up = (change ?? 0) > 0;
  const percent = change == null ? "" : `${(Math.abs(change) * 100).toFixed(1)}%`;
  return (
    <div role="group" aria-label={label} className={clsx("metric-card flex min-w-0 flex-col", bare ? "rounded-xl bg-surface-2/70 p-4" : "rounded-2xl surface-glass p-5")}>
      <div className="flex items-center justify-between gap-3">
        <p className="t-label">{label}</p>
        {icon && <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl tone-soft tone-icon">{icon}</span>}
      </div>
      <div className="mt-3">
        <p className="min-w-0 break-words font-heading text-[clamp(1.25rem,2vw,1.75rem)] font-semibold tracking-tight text-content">{value}</p>
      </div>
      {note && <p className="mt-1 text-xs text-content-muted">{note}</p>}
      {/* Pinned to the bottom so comparisons line up across a row of equal-height tiles. */}
      <div className="mt-auto pt-3">
        {change == null
          ? <p className="text-xs text-content-muted">{unavailable}</p>
          : <p className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-content-muted">
              {moved
                ? <span className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold"
                    style={{ color: up ? "var(--success)" : "var(--danger)", background: tint(up ? "var(--success)" : "var(--danger)") }}>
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
