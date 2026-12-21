import { Minus, TrendingDown, TrendingUp } from "@/components/ui/icons";
import { weekStartLabel, type ChangeDescription } from "@/components/charts/forecastAggregate";

/** "8% more than the last 12 recorded weeks. Busiest week: w/c 21 Dec." No colour judgement: more demand is not good or bad by itself. */
export function ChangeLede({ change, peak }: { change: ChangeDescription; peak: { date: string } | null }) {
  const Icon = change.direction === "up" ? TrendingUp : change.direction === "down" ? TrendingDown : change.direction === "flat" ? Minus : null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={change.direction ? "inline-flex items-center gap-1 font-semibold text-content" : undefined}>
        {Icon && <Icon size={14} aria-hidden="true" />}{change.text}
      </span>
      {peak && <span>Busiest week: w/c {weekStartLabel(peak.date)}.</span>}
    </p>
  );
}
