import { describe, expect, it } from "vitest";
import type { SubscriptionSummary } from "@/api/billing";
import { blocksNewPlan, daysLeft, FREE_TRIAL_DAYS } from "./trial";

const base: SubscriptionSummary = {
  id: "s1",
  plan_id: "growth_monthly",
  status: "trialing",
  current_period_start: "2026-12-01T00:00:00Z",
  current_period_end: "2026-12-15T00:00:00Z",
  cancel_at_period_end: false,
  razorpay_subscription_id: null,
  is_free_trial: true,
};

describe("blocksNewPlan mirrors the server", () => {
  it("lets no subscription, a free trial, an abandoned checkout and a cancelled plan buy a plan", () => {
    expect(blocksNewPlan(null)).toBe(false);
    expect(blocksNewPlan(base)).toBe(false);
    expect(blocksNewPlan({ ...base, status: "incomplete", is_free_trial: false, razorpay_subscription_id: "sub_1" })).toBe(false);
    expect(blocksNewPlan({ ...base, status: "cancelled", is_free_trial: false, razorpay_subscription_id: "sub_1" })).toBe(false);
  });

  it("blocks only a live paid subscription", () => {
    for (const status of ["active", "past_due", "trialing"] as const) {
      expect(blocksNewPlan({ ...base, status, is_free_trial: false, razorpay_subscription_id: "sub_1" })).toBe(true);
    }
  });
});

describe("daysLeft", () => {
  it("counts whole days and never goes below zero", () => {
    expect(daysLeft(base, new Date("2026-12-06T12:00:00Z"))).toBe(9);
    expect(daysLeft(base, new Date("2026-12-20T00:00:00Z"))).toBe(0);
  });
});

it("matches the trial length on the server's Growth plan", () => {
  expect(FREE_TRIAL_DAYS).toBe(14);
});
