import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { BillingPage } from "./Billing";

const api = vi.hoisted(() => ({ listPlans: vi.fn(), getSubscription: vi.fn(), usage: vi.fn(), getConfig: vi.fn() }));
vi.mock("@/api/billing", () => ({ billingApi: api }));

const plan = { id: "p1", display_name: "Growth", tier: "growth", base_price_cents: 100000, billing_interval: "month", included_quotas: { skus: 100 }, overage_rates_cents: {} };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BillingPage /></QueryClientProvider>);
const source = readFileSync("src/pages/Billing.tsx", "utf8");

beforeEach(() => {
  vi.clearAllMocks();
  api.listPlans.mockResolvedValue([plan]);
  api.getSubscription.mockResolvedValue(null);
  api.usage.mockResolvedValue({
    period_start: null,
    period_end: null,
    meters: {
      skus: { used: 80, limit: 100, pct: 0.8, measured: true },
      seats: { used: 2, limit: null, pct: 0, measured: true },
    },
  });
  api.getConfig.mockResolvedValue({ configured: false, key_id: null });
});

it("treats a null subscription as a real answer", async () => {
  renderPage();
  expect(await screen.findByText(/No active subscription/)).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Subscribe" })).toBeEnabled();
});

it("never reads a failed subscription load as no subscription", async () => {
  api.getSubscription.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry subscription" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(screen.queryByText(/No active subscription/)).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Subscribe" })).toBeDisabled();
});

it("shows failed plans and usage with their own retries", async () => {
  api.listPlans.mockRejectedValue(new Error("down"));
  api.usage.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry plans" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Retry usage" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Subscribe" })).not.toBeInTheDocument();
});

it("reports usage against the limit and an unlimited meter in words", async () => {
  renderPage();
  expect(await screen.findByText("of 100")).toBeInTheDocument();
  expect(screen.getByText("No limit")).toBeInTheDocument();
});

it("has no invisible call to action, emoji toast or payload logging", () => {
  expect(source).not.toMatch(/text-white|🔒|console\.log|hover:scale|slate-/);
});

const DAY = 86_400_000;
const summary = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  plan_id: "p1",
  status: "trialing",
  current_period_start: new Date(Date.now() - 5 * DAY).toISOString(),
  current_period_end: new Date(Date.now() + 9 * DAY - 60_000).toISOString(),
  cancel_at_period_end: false,
  razorpay_subscription_id: null,
  is_free_trial: true,
  ...over,
});

it("shows a free trial as a trial, with the days left and nothing to cancel", async () => {
  api.getSubscription.mockResolvedValue(summary());
  renderPage();
  expect(await screen.findByText("Free trial")).toBeInTheDocument();
  expect(screen.getByText(/9 days left/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /manage payment/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /cancel at period end/i })).not.toBeInTheDocument();
});

it("lets a trial, an abandoned checkout or a cancelled plan buy a plan", async () => {
  for (const sub of [
    summary(),
    summary({ status: "incomplete", is_free_trial: false, razorpay_subscription_id: "sub_1" }),
    summary({ status: "cancelled", is_free_trial: false, razorpay_subscription_id: "sub_1" }),
  ]) {
    api.getSubscription.mockResolvedValue(sub);
    const { unmount } = renderPage();
    expect(await screen.findByRole("button", { name: "Subscribe" })).toBeEnabled();
    expect(screen.queryByText("Current Plan")).not.toBeInTheDocument();
    unmount();
  }
});

it("keeps 'cancel first' for a live paid plan", async () => {
  api.listPlans.mockResolvedValue([plan, { ...plan, id: "p2", display_name: "Scale", tier: "scale" }]);
  api.getSubscription.mockResolvedValue(summary({ status: "active", is_free_trial: false, razorpay_subscription_id: "sub_1" }));
  renderPage();
  expect(await screen.findByText("Current Plan")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancel current plan to switch" })).toBeDisabled();
});

it("says billing starts today when subscribing during the trial", async () => {
  api.getSubscription.mockResolvedValue(summary());
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  expect(await screen.findByText("Billing starts today. Your free trial ends when this plan activates.")).toBeInTheDocument();
});

it("says a meter is not measured instead of showing zero", async () => {
  api.usage.mockResolvedValue({
    period_start: null,
    period_end: null,
    meters: {
      forecast_row: { used: null, limit: 250000, pct: 0, measured: false },
      user_seat: { used: 2, limit: 5, pct: 0.4, measured: true },
    },
  });
  renderPage();
  expect(await screen.findByText("Not measured yet")).toBeInTheDocument();
  expect(screen.getByText("of 5")).toBeInTheDocument();
});

it("has no test payment box", () => {
  expect(source).not.toMatch(/Standard Web Checkout|Test Standard Checkout|RazorpayCheckoutButton/);
});
