import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth";
import { WebhooksPage } from "./Webhooks";

const api = vi.hoisted(() => ({ list: vi.fn(), deliveries: vi.fn(), create: vi.fn(), remove: vi.fn(), retry: vi.fn() }));
vi.mock("@/api/webhooks", () => ({
  webhooksApi: api,
  WEBHOOK_EVENT_TYPES: ["forecast.completed"],
  eventTypesFor: () => ["forecast.completed"],
}));

const endpoint = { id: "e1", url: "https://acme.test/hook", enabled_events: ["forecast.completed"], is_active: true, description: null, last_delivery_at: null, failure_count: 2, created_at: "2026-10-26T08:00:00Z" };
const delivery = { id: 7, endpoint_id: "e1", event_type: "forecast.completed", event_id: "evt_1", status: "failed", attempt_count: 2, response_status: 500, response_body: "boom", payload: { run: 1 }, delivered_at: null, next_retry_at: null, created_at: "2026-10-26T08:00:00Z" };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><WebhooksPage /></QueryClientProvider>);
const source = readFileSync("src/pages/Webhooks.tsx", "utf8");

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ industry: "fashion" });
  api.list.mockResolvedValue([endpoint]);
  api.deliveries.mockResolvedValue([delivery]);
});

it("does not call a failed endpoint load an empty list", async () => {
  api.list.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry endpoints" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(screen.queryByText("No webhook endpoints configured yet.")).not.toBeInTheDocument();
});

it("does not call a failed delivery load an empty history", async () => {
  api.deliveries.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry deliveries" })).toBeInTheDocument();
  expect(screen.queryByText("No webhook deliveries recorded yet.")).not.toBeInTheDocument();
});

it("inspects a delivery in a drawer with real tabs", async () => {
  renderPage();
  await userEvent.click((await screen.findAllByText("forecast.completed")).find((el) => el.closest("tr"))!);
  const drawer = await screen.findByRole("dialog", { name: "Delivery Inspector" });
  expect(within(drawer).getByRole("tab", { name: /Request JSON Payload/ })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(within(drawer).getByRole("tab", { name: /Response Header Body/ }));
  expect(within(drawer).getByText("boom")).toBeInTheDocument();
  await userEvent.click(within(drawer).getByRole("button", { name: "Re-deliver Payload" }));
  await waitFor(() => expect(api.retry).toHaveBeenCalledWith(7));
});

it("names the copy control and keeps it reachable by keyboard", async () => {
  renderPage();
  const copy = await screen.findByRole("button", { name: "Copy to clipboard" });
  expect(copy.className).toMatch(/focus-visible:opacity-100/);
});

it("shows no literal markdown, pulse or invisible text", () => {
  expect(source).not.toMatch(/\*\*only|animate-pulse|text-rose-300|tab-group-container/);
});
