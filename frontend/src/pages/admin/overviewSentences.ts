import type { Overview } from "@/api/admin";
import { formatCount, formatInr } from "@/components/admin/format";

/** The Overview's card sentences: the takeaway comes first, in words, then the figure. */

export const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ---- Sentences (exact copy from the M2 plan, Task 20) ------------------------

export function customersSentence(o: Overview): string {
  const active = o.customers.active;
  const trials = o.trials_ending_7d.length;
  let sentence = `${formatCount(active)} ${plural(active, "customer is active.", "customers are active.")}`;
  if (trials > 0) sentence += ` ${formatCount(trials)} ${plural(trials, "trial ends this week.", "trials end this week.")}`;
  return sentence;
}

export function notCountedSentence(o: Overview): string | null {
  const parts = [
    o.not_counted.internal > 0 ? `${formatCount(o.not_counted.internal)} internal` : null,
    o.not_counted.sandbox > 0 ? `${formatCount(o.not_counted.sandbox)} sandbox` : null,
  ].filter(Boolean);
  return parts.length ? `Not counted: ${parts.join(", ")}` : null;
}

export function signupsSentence(o: Overview): string {
  const n = o.signups_30d.reduce((sum, d) => sum + d.count, 0);
  return `${formatCount(n)} new ${plural(n, "workspace", "workspaces")} in the last 30 days (UTC).`;
}

export function revenueSentence(o: Overview): string {
  return `Monthly revenue from priced plans the team switched on: ${formatInr(o.mrr.amount_cents)}.`;
}

export function runsSentence(o: Overview): string {
  const atLeast = o.jobs_truncated ? "at least " : "";
  const ran = o.forecast_runs_today.forecast + o.forecast_runs_today.hybrid;
  const first = `${atLeast}${formatCount(ran)} ${plural(ran, "forecast ran", "forecasts ran")} today (UTC).`;
  const second = `${atLeast}${formatCount(o.failed_runs_24h)} failed in the last 24 hours.`;
  return `${capitalise(first)} ${capitalise(second)}`;
}

export function jobsSentence(o: Overview): string {
  const atLeast = o.jobs_truncated ? "at least " : "";
  const { pending, stale } = o.jobs;
  return capitalise(
    `${atLeast}${formatCount(pending)} ${plural(pending, "job", "jobs")} waiting, ${atLeast}${formatCount(stale)} stuck.`,
  );
}

export function modelsSentence(o: Overview): string {
  const { promoted, native, none } = o.models;
  return (
    `${formatCount(promoted)} ${plural(promoted, "uses", "use")} a promoted model, ` +
    `${formatCount(native)} ${plural(native, "uses", "use")} native Chronos\u20112, ` +
    `${formatCount(none)} ${plural(none, "has", "have")} no forecast yet.`
  );
}

export function integrationsSentence(o: Overview): string {
  const n = o.integrations_in_error_total;
  if (n === 0) return "No integration is in error.";
  return `${formatCount(n)} ${plural(n, "integration is", "integrations are")} in error.`;
}

export function activitySentence(o: Overview): string {
  const { last_7d, dormant, never } = o.activity;
  return (
    `${formatCount(last_7d)} ${plural(last_7d, "customer", "customers")} signed in this week. ` +
    `${formatCount(dormant)} ${plural(dormant, "has", "have")} gone quiet for over 30 days. ` +
    `${formatCount(never)} never signed in.`
  );
}
