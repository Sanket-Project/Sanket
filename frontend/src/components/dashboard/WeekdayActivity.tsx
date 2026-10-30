import { weekdayActivity } from "@/components/dashboard/dashboardData";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { fmtNumber } from "@/utils/format";

type Series = Parameters<typeof weekdayActivity>[0];

/** Average units per weekday over the complete recorded days in the chosen range. */
export function WeekdayActivity({ series, loading, failed, onRetry }: {
  series?: Series; loading: boolean; failed: boolean; onRetry: () => void;
}) {
  const { days, busiest } = series ? weekdayActivity(series) : { days: [], busiest: null };
  const peak = busiest == null ? 0 : (days[busiest].average as number);
  return (
    <section role="group" aria-label="Busiest day" className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <h2 className="font-heading text-[15px] font-semibold tracking-tight text-content">Busiest day</h2>
      {loading ? <LoadingState variant="chart" label="Loading busiest day" />
        : failed ? <ErrorState title="Busiest day unavailable" retryLabel="Retry busiest day" onRetry={onRetry} />
        : busiest == null ? <UnavailableState title="No daily sales in this range" reason="Pick a longer range, or connect a sales source and import your history." />
        : <>
          <p className="mt-1 text-xs leading-relaxed text-content-muted">
            {days[busiest].label} is your busiest day — {fmtNumber(Math.round(peak))} units a day on average.
          </p>
          <ol className="mt-4 grid grid-cols-7 items-end gap-2" style={{ height: 150 }}>
            {days.map((day, index) => {
              const isPeak = index === busiest;
              return (
                <li key={day.label} className="flex h-full min-w-0 flex-col items-center justify-end gap-1.5">
                  <span className="sr-only">{day.average == null ? `${day.label}: no records` : `${day.label}: ${fmtNumber(Math.round(day.average))} units a day on average`}</span>
                  <span aria-hidden="true" className={`text-xs font-semibold tabular-nums ${isPeak ? "text-content" : "invisible"}`}>{fmtNumber(Math.round(peak))}</span>
                  <span aria-hidden="true" className="flex w-full flex-1 items-end rounded-full bg-surface-3">
                    <span className={`w-full rounded-full transition-[height] duration-base ease-standard ${isPeak ? "bg-[var(--accent)]" : "bg-[color-mix(in_srgb,var(--accent)_32%,var(--surface))]"}`}
                      style={{ height: day.average == null ? 0 : `${Math.max(6, (day.average / peak) * 100)}%` }} />
                  </span>
                  <span aria-hidden="true" className={`text-xs ${isPeak ? "font-semibold text-content" : "text-content-muted"}`}>{day.label}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-content-subtle">Recorded days only; today is left out until it finishes.</p>
        </>}
    </section>
  );
}
