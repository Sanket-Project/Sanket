import { Link } from "react-router-dom";

/** A data-readiness score; never a probability of forecast accuracy. */
export function ConfidenceGauge({ score, band, pending, failed, reason }: {
  score: number | null; band: "High" | "Moderate" | "Low" | null; pending: boolean; failed: boolean; reason?: string;
}) {
  const shown = score != null && !failed;
  const value = failed ? "Unavailable" : shown ? `${score} / 100` : pending ? "Checking…" : "Not scored";
  return <section role="group" aria-label="Data readiness" className="min-w-0 rounded-2xl surface-glass p-5">
    <h2 className="t-card">Data readiness</h2>
    <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
      <p className="font-heading text-3xl font-semibold tabular-nums text-content">{value}</p>
      {shown && band && <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-content-muted">{band}</span>}
    </div>
    {shown && <div role="meter" aria-label="Data readiness score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-valuetext={`${score} out of 100${band ? `, ${band}` : ""}`} className="mt-4 h-2 overflow-hidden rounded-full bg-surface-3">
      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
    </div>}
    <p className="mt-4 text-sm leading-relaxed text-content-muted">{failed ? "Data readiness could not be loaded. Refresh brief to retry."
      : !shown ? reason ?? "A saved forecast is needed to assess data readiness."
      : "Shows how ready your recorded data is to support a forecast. It does not measure forecast accuracy."}</p>
    {shown && reason && <p className="mt-2 text-xs leading-relaxed text-content-muted">{reason}</p>}
    <Link to="/workspace/forecasts" className="focus-ring mt-4 inline-flex rounded-lg border border-line px-3 py-2 text-xs font-semibold text-content hover:border-line-strong">View reasons</Link>
  </section>;
}
