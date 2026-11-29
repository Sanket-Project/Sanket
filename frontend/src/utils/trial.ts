import type { SubscriptionSummary } from "@/api/billing";

/** Length of the free trial: `plans.trial_days` for growth_monthly on the server. */
export const FREE_TRIAL_DAYS = 14;

const LIVE_STATUSES: ReadonlySet<SubscriptionSummary["status"]> = new Set(["trialing", "active", "past_due"]);

/**
 * Mirrors start_subscription on the server: only a live paid subscription
 * stops the workspace buying a plan. A free trial, an abandoned checkout and a
 * cancelled plan do not.
 */
export function blocksNewPlan(sub: SubscriptionSummary | null | undefined): boolean {
  return !!sub && !sub.is_free_trial && LIVE_STATUSES.has(sub.status);
}

/** Whole days left in a subscription period, never negative. */
export function daysLeft(sub: Pick<SubscriptionSummary, "current_period_end">, now: Date = new Date()): number {
  const ms = new Date(sub.current_period_end).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}
