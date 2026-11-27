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
    <section role="group" aria-label="Busiest day" className="min-w-0 rounded-2xl surface-glass p-5">
      <h2 className="font-heading text-[15px] font-semibold tracking-tight text-content">Busiest day</h2>
      {loading ? <LoadingState variant="chart" label="Loading busiest day" />
        : failed ? <ErrorState title="Busiest day unavailable" retryLabel="Retry busiest day" onRetry={onRetry} />
        : busiest == null ? <UnavailableState title="No daily sales in this range" reason="Pick a longer range, or connect a sales source and import your history." />
        : <>
          <p className="mt-1 text-xs leading-relaxed text-content-muted">
            {days[busiest].label} is your busiest day — {fmtNumber(Math.round(peak))} units a day on average.
          </p>
          <p className="mt-4 text-xs font-medium text-content-muted">Items sold per day · average</p>
          <ol className="mt-3 space-y-3">
            {days.map((day, index) => {
              const isPeak = index === busiest;
              return <li key={day.label} className="grid grid-cols-[2rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm">
                <span className={isPeak ? "font-semibold text-content" : "text-content-muted"}>{day.label}</span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-3">
                  <span className={`block h-full rounded-full ${isPeak ? "bg-[var(--accent)]" : "bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))]"}`}
                    style={{ width: peak > 0 && day.average != null ? `${day.average / peak * 100}%` : "0%" }} />
                </span>
                <span className={`text-right tabular-nums ${isPeak ? "font-semibold text-content" : "text-content-muted"}`}>{day.average == null ? "No records" : fmtNumber(Math.round(day.average))}</span>
              </li>;
            })}
          </ol>
          <p className="mt-3 text-xs text-content-subtle">Recorded days only; today is left out until it finishes.</p>
        </>}
    </section>
  );
}
