import type { ApiMetrics, ApiWindow } from "@/api/admin";
import { formatCount } from "@/components/admin/format";

const WINDOW_MINUTES: Record<ApiWindow, number> = { "1h": 60, "24h": 24 * 60, "7d": 7 * 24 * 60 };
const WINDOW_PHRASE: Record<ApiWindow, string> = { "1h": "the last hour", "24h": "the last 24 hours", "7d": "the last 7 days" };

export const PERCENT = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export interface ApiPoint {
  start: number;
  p95_ms: number | null;
  error_pct: number | null;
}

/**
 * Every step of the window, oldest first, aligned like the server's (multiples of the step
 * since the epoch). A step the server left out had no requests, so it stays a gap: null,
 * never zero, so the lines break instead of dipping.
 */
export function fillGaps(metrics: ApiMetrics): ApiPoint[] {
  const stepMs = metrics.step_minutes * 60_000;
  const floor = (ms: number) => ms - (((ms % stepMs) + stepMs) % stepMs);
  const end = floor(Date.parse(metrics.observed_at));
  const begin = floor(Date.parse(metrics.observed_at) - WINDOW_MINUTES[metrics.window] * 60_000);
  const byStart = new Map(metrics.points.map((p) => [Date.parse(p.start), p]));
  const points: ApiPoint[] = [];
  for (let at = begin; at <= end; at += stepMs) {
    const p = byStart.get(at);
    points.push({
      start: at,
      p95_ms: p?.p95_ms ?? null,
      error_pct: p ? p.errors_5xx_rate * 100 : null,
    });
  }
  return points;
}

/**
 * The server's last latency bucket bound (backend LATENCY_BOUNDS_MS). A p95 at this value
 * means the step overflowed it: how much slower is not known, so it is never "within".
 */
export const SLOWEST_BOUND_MS = 5000;

/**
 * The chart's one-sentence reading. The slowest step's p95 is an honest bound for the
 * whole window: at least 95 % of every step's requests finished within it.
 */
export function takeaway(metrics: ApiMetrics): string {
  const phrase = WINDOW_PHRASE[metrics.window];
  const requests = metrics.points.reduce((sum, p) => sum + p.requests, 0);
  if (requests === 0) return `No API requests were recorded in ${phrase}.`;
  const errors = metrics.points.reduce((sum, p) => sum + p.errors_5xx_rate * p.requests, 0);
  const rate = `${PERCENT.format((errors / requests) * 100)} %`;
  const p95s = metrics.points.map((p) => p.p95_ms).filter((v): v is number => v !== null);
  if (p95s.length === 0) return `In ${phrase}, ${rate} of requests failed with a server error.`;
  const worst = Math.max(...p95s);
  if (worst >= SLOWEST_BOUND_MS) {
    return `In ${phrase}, more than 5 % of requests took over ${formatCount(SLOWEST_BOUND_MS)} ms at some point, and ${rate} failed with a server error.`;
  }
  return `In ${phrase}, 95 % of requests finished within ${formatCount(Math.round(worst))} ms, and ${rate} failed with a server error.`;
}
