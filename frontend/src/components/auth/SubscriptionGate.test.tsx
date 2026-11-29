import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  getConfig: vi.fn(),
  startTrial: vi.fn(),
  startSubscription: vi.fn(),
  verifySubscription: vi.fn(),
}));
vi.mock("@/api/billing", () => ({ billingApi: api }));
import { SubscriptionGate } from "./SubscriptionGate";
import { useAuthStore } from "@/stores/auth";

const renderGate = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/workspace"]}>
        <SubscriptionGate><p>Workspace content</p></SubscriptionGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.getSubscription.mockResolvedValue(null);
  api.getConfig.mockResolvedValue({ configured: false, key_id: null });
  useAuthStore.setState({ role: "owner", email: "owner@atelier.example.com" });
});

it("starts the free trial in one click, with no card or billing form", async () => {
  api.startTrial.mockResolvedValue({ id: "s1", status: "trialing", is_free_trial: true });
  renderGate();
  expect(await screen.findByText("No card needed. Choose a plan before it ends to keep going.")).toBeInTheDocument();
  expect(screen.queryByText(/then ₹4,995\/mo/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Start Free Trial" }));
  await waitFor(() => expect(api.startTrial).toHaveBeenCalledTimes(1));
  expect(api.startSubscription).not.toHaveBeenCalled();
  expect(screen.queryByText("Confirm Subscription Setup")).not.toBeInTheDocument();
});

it("tells a viewer that the owner starts the trial", async () => {
  useAuthStore.setState({ role: "viewer" });
  renderGate();
  expect(await screen.findByRole("button", { name: "Ask your workspace owner" })).toBeDisabled();
});
