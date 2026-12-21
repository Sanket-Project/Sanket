import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { SubscriptionGate } from "./SubscriptionGate";

const api = vi.hoisted(() => ({ getSubscription: vi.fn(), startSubscription: vi.fn() }));
vi.mock("@/api/billing", () => ({ billingApi: api }));

const TEAM =
  "Paid plans are switched on by our team for now. Email billing@sanket-supply.com to continue.";
const source = readFileSync("src/components/auth/SubscriptionGate.tsx", "utf8");

const renderGate = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <SubscriptionGate>
          <div>workspace content</div>
        </SubscriptionGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.getSubscription.mockResolvedValue(null);
});

it("starts a trial from the confirmation without mentioning payment", async () => {
  renderGate();
  fireEvent.click(await screen.findByRole("button", { name: "Start Free Trial" }));

  expect(screen.getByRole("button", { name: "Start free trial" })).toBeInTheDocument();
  expect(screen.queryByText(/payment/i)).not.toBeInTheDocument();
});

it("shows the team message when the server refuses a paid plan", async () => {
  api.startSubscription.mockRejectedValue({ response: { status: 409, data: { detail: TEAM } } });
  renderGate();
  fireEvent.click(await screen.findByRole("button", { name: "Start Free Trial" }));
  fireEvent.change(screen.getByPlaceholderText("you@company.com"), {
    target: { value: "owner@example.com" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Start free trial" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("switched on by our team");
  expect(api.startSubscription).toHaveBeenCalledWith({
    plan_id: "growth_monthly",
    billing_email: "owner@example.com",
  });
});

it("tells a workspace whose trial ended that the team switches paid plans on", async () => {
  api.getSubscription.mockResolvedValue({
    id: "s1",
    plan_id: "growth_monthly",
    status: "trialing",
    current_period_start: "2026-01-01T00:00:00Z",
    current_period_end: "2026-01-15T00:00:00Z",
    cancel_at_period_end: false,
  });
  renderGate();

  expect(await screen.findByText(/switched on by our team/)).toBeInTheDocument();
  const contact = screen.getAllByRole("link", { name: /billing@sanket-supply\.com/ })[0];
  expect(contact).toHaveAttribute("href", expect.stringContaining("mailto:billing@sanket-supply.com"));
  expect(screen.queryByRole("button", { name: /Select (Growth|Scale)/ })).not.toBeInTheDocument();
});

it("has no payment-provider code left", () => {
  expect(source).not.toMatch(/razorpay|short_url|redirect/i);
});
