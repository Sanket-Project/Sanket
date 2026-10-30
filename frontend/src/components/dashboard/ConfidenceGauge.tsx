import { Link } from "react-router-dom";

const TICKS = 36;
const CENTER = 80;

/** Radial tick marks along a half circle, left to right; the first `filled` are lit. */
function ticks(filled: number) {
  return Array.from({ length: TICKS }, (_, i) => {
    const angle = Math.PI + (i / (TICKS - 1)) * Math.PI;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return <line key={i} x1={CENTER + cos * 56} y1={CENTER + sin * 56} x2={CENTER + cos * 72} y2={CENTER + sin * 72}
      stroke={i < filled ? "var(--accent)" : "var(--border)"} strokeWidth={4} strokeLinecap="round" />;
  });
}

/**
 * The portfolio confidence heuristic as a half-circle gauge. It measures data
 * quality and forecast readiness, never held-out accuracy, and says so.
 */
export function ConfidenceGauge({ score, band, pending, failed, reason }: {
  score: number | null; band: "High" | "Moderate" | "Low" | null; pending: boolean; failed: boolean; reason?: string;
}) {
  const shown = score != null && !failed;
  const value = failed ? "Unavailable" : shown ? `${score} / 100` : pending ? "Checking…" : "Not scored";
  return (
    <section role="group" aria-label="Forecast confidence" className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <h2 className="font-heading text-[15px] font-semibold tracking-tight text-content">Forecast confidence</h2>
      <div className="relative mx-auto mt-3 max-w-[260px]">
        <svg aria-hidden="true" viewBox="0 0 160 90" className="w-full">{ticks(shown ? Math.round((score / 100) * TICKS) : 0)}</svg>
        <div className="absolute inset-x-0 bottom-0 text-center">
          <p className="whitespace-nowrap font-heading text-2xl font-semibold tabular-nums text-content">{value}</p>
          {shown && band && <p className="text-xs font-medium text-content-muted">{band}</p>}
        </div>
      </div>
      <p className="mt-3 text-center text-xs leading-relaxed text-content-subtle">
        {failed ? "Confidence could not be loaded. Refresh brief to retry."
          : score == null ? reason ?? "A saved forecast is needed to assess confidence."
          : "Data quality and forecast readiness — a heuristic, not forecast accuracy."}
      </p>
      <div className="mt-3 text-center">
        <Link to="/workspace/forecasts" className="inline-flex rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-content transition-colors duration-fast ease-standard hover:border-line-strong">View reasons</Link>
      </div>
    </section>
  );
}
