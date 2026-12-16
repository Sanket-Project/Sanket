import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BillingPage } from "./Billing";

const api = vi.hoisted(() => ({ listPlans: vi.fn(), getSubscription: vi.fn(), usage: vi.fn(), startSubscription: vi.fn(), cancel: vi.fn() }));
vi.mock("@/api/billing", () => ({ billingApi: api }));

const plan = { id: "p1", display_name: "Growth", tier: "growth", base_price_cents: 100000, billing_interval: "month", included_quotas: { skus: 100 }, overage_rates_cents: {} };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BillingPage /></QueryClientProvider>);
const source = readFileSync("src/pages/Billing.tsx", "utf8");

beforeEach(() => {
  vi.clearAllMocks();
  api.listPlans.mockResolvedValue([plan]);
  api.getSubscription.mockResolvedValue(null);
  api.usage.mockResolvedValue({ period_start: null, period_end: null, meters: { skus: { used: 80, limit: 100, pct: 0.8 }, seats: { used: 2, limit: null, pct: 0 } } });
});

it("treats a null subscription as a real answer", async () => {
  renderPage();
  expect(await screen.findByText(/No active subscription/)).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Start free trial" })).toBeEnabled();
});

it("never reads a failed subscription load as no subscription", async () => {
  api.getSubscription.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry subscription" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(screen.queryByText(/No active subscription/)).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Start free trial" })).toBeDisabled();
});

it("shows failed plans and usage with their own retries", async () => {
  api.listPlans.mockRejectedValue(new Error("down"));
  api.usage.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry plans" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Retry usage" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Start free trial" })).not.toBeInTheDocument();
});

it("reports usage against the limit and an unlimited meter in words", async () => {
  renderPage();
  expect(await screen.findByText("of 100")).toBeInTheDocument();
  expect(screen.getByText("No limit")).toBeInTheDocument();
});

it("has no invisible call to action, emoji toast or payload logging", () => {
  expect(source).not.toMatch(/text-white|🔒|console\.log|hover:scale|slate-/);
});

const active = { id: "s1", plan_id: "p1", status: "active", current_period_start: "2026-12-01T00:00:00Z", current_period_end: "2027-01-01T00:00:00Z", cancel_at_period_end: false };

it("offers no payment, checkout or portal action", async () => {
  api.getSubscription.mockResolvedValue(active);
  renderPage();
  expect(await screen.findByRole("button", { name: "Cancel at period end" })).toBeInTheDocument();
  const actions = [...screen.queryAllByRole("button"), ...screen.queryAllByRole("link")].map((el) => el.textContent ?? "");
  expect(actions.filter((text) => /payment|checkout|pay\b/i.test(text))).toEqual([]);
  expect(source).not.toMatch(/razorpay|portal|redirect/i);
});

it("sends a subscribed workspace to the team to change plans", async () => {
  api.listPlans.mockResolvedValue([plan, { ...plan, id: "p2", display_name: "Scale", tier: "scale" }]);
  api.getSubscription.mockResolvedValue(active);
  renderPage();
  const ask = await screen.findByRole("link", { name: "Ask our team" });
  expect(ask).toHaveAttribute("href", expect.stringContaining("mailto:billing@sanket-supply.com"));
  expect(screen.getByText(/switched on by our team/)).toBeInTheDocument();
});
