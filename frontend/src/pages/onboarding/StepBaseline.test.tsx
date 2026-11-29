import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ health: vi.fn(), refresh: vi.fn(), latest: vi.fn(), hybrid: vi.fn() }));
vi.mock("@/api/forecasts", () => ({ forecastsApi: api }));
vi.mock("@/api/hybridForecast", () => ({ hybridForecastApi: { create: api.hybrid, get: vi.fn() } }));
const billing = vi.hoisted(() => ({ getSubscription: vi.fn(), startTrial: vi.fn() }));
vi.mock("@/api/billing", () => ({ billingApi: billing }));
import { useAuthStore } from "@/stores/auth";
import { StepBaseline } from "./StepBaseline";

it("starts an operational baseline rather than an unvalidated trend scenario", async () => {
  api.health.mockResolvedValue({ status: "ok" });
  api.refresh.mockResolvedValue({ refresh: { id: "r1", status: "pending" }, stale: true });
  api.latest.mockResolvedValue({ refresh: { id: "r1", status: "pending" }, forecast: null, stale: true });
  render(<QueryClientProvider client={new QueryClient()}><StepBaseline thisStep="baseline" save={vi.fn()} /></QueryClientProvider>);
  const button = screen.getByRole("button", { name: "Generate baseline" });
  await waitFor(() => expect(button).toBeEnabled());
  expect(api.refresh).not.toHaveBeenCalled();
  await userEvent.click(button);
  await waitFor(() => expect(api.refresh).toHaveBeenCalledWith({ force_zero_shot: true }));
  expect(api.hybrid).not.toHaveBeenCalled();
});

const paywall = { response: { status: 402, data: { detail: "An active subscription is required." } } };
const renderStep = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><StepBaseline thisStep="baseline" save={vi.fn()} /></MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  billing.getSubscription.mockReset();
  billing.startTrial.mockReset();
  useAuthStore.setState({ role: "owner" });
});

it("offers the free trial when the forecast step is behind the paywall", async () => {
  api.health.mockRejectedValueOnce(paywall).mockResolvedValue({ status: "ok" });
  billing.getSubscription.mockResolvedValue(null);
  billing.startTrial.mockResolvedValue({ id: "s1", status: "trialing", is_free_trial: true });
  renderStep();
  expect(await screen.findByText("Your workspace is set up. Start your free 14-day trial to build your first forecast. No card needed.")).toBeInTheDocument();
  expect(screen.queryByText("Forecast engine unavailable")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Start free trial" }));
  expect(billing.startTrial).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.getByRole("button", { name: "Generate baseline" })).toBeEnabled());
});

it("sends a workspace whose trial has ended to the plans", async () => {
  api.health.mockRejectedValueOnce(paywall);
  billing.getSubscription.mockResolvedValue({
    id: "s1", plan_id: "growth_monthly", status: "trialing", is_free_trial: true, razorpay_subscription_id: null,
    current_period_start: "2026-11-01T00:00:00Z", current_period_end: "2026-11-15T00:00:00Z", cancel_at_period_end: false,
  });
  renderStep();
  expect(await screen.findByText("Your free trial has ended. Choose a plan to build forecasts.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Choose a plan" })).toHaveAttribute("href", "/workspace/billing");
  expect(screen.queryByRole("button", { name: "Start free trial" })).not.toBeInTheDocument();
});

it("asks a viewer to fetch the owner", async () => {
  useAuthStore.setState({ role: "viewer" });
  api.health.mockRejectedValueOnce(paywall);
  billing.getSubscription.mockResolvedValue(null);
  renderStep();
  expect(await screen.findByText("Ask your workspace owner to start the free trial.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Start free trial" })).not.toBeInTheDocument();
});

it("still reports a real engine outage as one", async () => {
  api.health.mockRejectedValueOnce({ response: { status: 503, data: { detail: "down" } } });
  renderStep();
  expect(await screen.findByText("Forecast engine unavailable")).toBeInTheDocument();
  expect(billing.getSubscription).not.toHaveBeenCalled();
});
