import { formatUtcDate } from "./format";

/**
 * Thirty UTC days of new workspaces as plain bars. Each bar carries its own text for
 * screen readers; the sentence that sums it up sits above the chart.
 */
export function SignupsChart({ days }: { days: { day: string; count: number }[] }) {
  const peak = Math.max(1, ...days.map((d) => d.count));
  return (
    <ol aria-label="Sign-ups per day (UTC)" className="flex h-24 items-end gap-0.5" role="list">
      {days.map((d) => {
        const label = `${formatUtcDate(d.day)}: ${d.count} ${d.count === 1 ? "sign-up" : "sign-ups"}`;
        return (
          <li key={d.day} className="flex h-full min-w-0 flex-1 items-end" title={label}>
            <span className="sr-only">{label}</span>
            <span
              aria-hidden="true"
              className={d.count > 0 ? "block w-full rounded-t bg-accent" : "block w-full rounded-t bg-surface-3"}
              style={{ height: d.count > 0 ? `${Math.max(8, (d.count / peak) * 100)}%` : "2px" }}
            />
          </li>
        );
      })}
    </ol>
  );
}
