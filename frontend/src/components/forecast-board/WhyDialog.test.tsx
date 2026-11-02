import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import type { BoardCard, WhyResponse } from "@/api/forecastBoard";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const api = vi.hoisted(() => ({ why: vi.fn(), forecast: vi.fn() }));
vi.mock("@/api/forecastBoard", () => ({ forecastBoardApi: { why: api.why } }));
vi.mock("@/api/locations", () => ({ locationsApi: { forecast: api.forecast } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { WhyDialog } from "./WhyDialog";

const card: BoardCard = {
  sku_id: "s1", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", group: "good",
  speed: { units_per_week: 28, units_90: 360, faster_than_pct: 85 }, trend_pct: 12,
  history: [{ week: "2026-10-26", units: 24 }], forecast: [{ week: "2026-11-02", p10: 20, p50: 30, p90: 41 }],
  cover_days: 9,
  advice: { state: "act", kind: "purchase_order", text: "Order 140 units this week", note: "", urgency: "high", more_actions: 0, decision_id: "d" },
};
const why: WhyResponse = {
  title: "Why order 140 units?", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", group: "good",
  lead: "You'll run out in about 9 days, but new stock takes 14 days to arrive.",
  speed: "Sells about 28 a week, faster than 85% of your SKUs.",
  working: [{ label: "Expected sales in the next 42 days", units: 180 }, { label: "Stock you already have", units: -40 }, { label: "Order now", units: 140, total: true }],
  facts: ["Sales rose 12% over the last 4 weeks"], readiness_reasons: ["Only 40 weeks of sales"],
  warehouses: [{ name: "Delhi", available_units: 42, weekly_units: 16, cover_days: 18, status: "healthy" },
    { name: "Pune", available_units: 12, weekly_units: null, cover_days: null, status: null }],
  other_actions: ["Move 30 units to Pune"], flags: ["The supplier's lead time is assumed, not recorded."],
  decision_id: "d", run_id: "run-1",
};
const renderDialog = (value: BoardCard | null = card, onClose = () => {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><WhyDialog card={value} onClose={onClose} /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { api.why.mockReset(); api.why.mockResolvedValue(why); });

it("shows the answer, the working, what shaped the forecast and each warehouse", async () => {
  renderDialog();
  const dialog = await screen.findByRole("dialog", { name: "Why order 140 units?" });
  expect(within(dialog).getByText(/You'll run out in about 9 days/)).toBeInTheDocument();
  expect(within(dialog).getByText("Sells about 28 a week, faster than 85% of your SKUs.")).toBeInTheDocument();
  expect(within(dialog).getByText("Expected sales in the next 42 days")).toBeInTheDocument();
  expect(within(dialog).getByText("− 40")).toBeInTheDocument();
  expect(within(dialog).getByText("140 units")).toBeInTheDocument();
  expect(within(dialog).getByText("Sales rose 12% over the last 4 weeks")).toBeInTheDocument();
  expect(within(dialog).getByRole("row", { name: /Delhi 42 16 18 days/ })).toBeInTheDocument();
  expect(within(dialog).getByRole("row", { name: /Pune 12 No data Unknown/ })).toBeInTheDocument();
  expect(within(dialog).getByText("Move 30 units to Pune")).toBeInTheDocument();
  expect(within(dialog).getByText(/lead time is assumed/)).toBeInTheDocument();
  expect(api.why).toHaveBeenCalledWith("s1", "baseline");
});

it("explains the trend change once for the whole run", async () => {
  api.why.mockResolvedValue({ ...why, hybrid: { shift_pct: 4, message: "Trend signals moved every SKU by the same +4.0%. This has not been proven to improve accuracy.",
    drivers: [{ source: "google_trends", kind: "search_interest", series_key: "google:kurta", contribution_pct: 0.04, signal_score: 0.5 }] } });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><WhyDialog card={card} onClose={() => {}} source="hybrid" /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/moved every SKU by the same \+4.0%/)).toBeInTheDocument();
  expect(screen.getByText("Kurta search demand")).toBeInTheDocument();
  expect(api.why).toHaveBeenCalledWith("s1", "hybrid");
});

it("shows no trend section on the normal forecast", async () => {
  renderDialog();
  await screen.findByText(/You'll run out/);
  expect(screen.queryByText("Trend signals")).not.toBeInTheDocument();
});

it("does not load until a card is chosen", () => {
  renderDialog(null);
  expect(api.why).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("offers a retry when the explanation fails", async () => {
  api.why.mockRejectedValue(new Error("offline"));
  renderDialog();
  expect(await screen.findByRole("button", { name: "Retry explanation" })).toBeInTheDocument();
});

it("links to Decisions when there is a decision and closes", async () => {
  const onClose = vi.fn();
  renderDialog(card, onClose);
  await screen.findByText(/You'll run out/);
  expect(screen.getByRole("link", { name: "Open in Decisions" })).toHaveAttribute("href", "/workspace/decisions");
  await userEvent.setup().click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalled();
});

it("hides the working when no order is involved", async () => {
  api.why.mockResolvedValue({ ...why, working: [], decision_id: null });
  renderDialog();
  await screen.findByText(/You'll run out/);
  expect(screen.queryByText("How we got to this number")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Open in Decisions" })).not.toBeInTheDocument();
});

it("loads the warehouse forecast only when its section is opened", async () => {
  api.forecast.mockResolvedValue({ locations: [], reason: "No split yet", degraded: false, unassigned_share: 0 });
  renderDialog();
  const label = await screen.findByText("Forecast by warehouse");
  expect(api.forecast).not.toHaveBeenCalled();
  const details = label.closest("details") as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  await waitFor(() => expect(api.forecast).toHaveBeenCalledWith("s1", "run-1"));
});
