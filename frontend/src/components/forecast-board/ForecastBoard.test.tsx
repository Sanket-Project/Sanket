import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import type { BoardCard, BoardResponse, BoardSource } from "@/api/forecastBoard";

const api = vi.hoisted(() => ({ get: vi.fn(), cards: vi.fn(), why: vi.fn(), refresh: vi.fn(), xlsx: vi.fn() }));
vi.mock("@/api/forecastBoard", () => ({ forecastBoardApi: { get: api.get, cards: api.cards, why: api.why } }));
vi.mock("@/api/decisions", () => ({ decisionsApi: { refresh: api.refresh } }));
vi.mock("@/api/export", () => ({ exportApi: { forecastBoardXlsx: api.xlsx } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { ForecastBoard } from "./ForecastBoard";

const card = (code: string): BoardCard => ({
  sku_id: code, sku_code: code, product_name: `Product ${code}`, variant: null, group: "good",
  speed: { units_per_week: 10, units_90: 120, faster_than_pct: 50 }, trend_pct: 0,
  history: [{ week: "2026-10-26", units: 10 }], forecast: [{ week: "2026-11-02", p10: 8, p50: 10, p90: 12 }], cover_days: 20,
  advice: { state: "none", kind: null, text: "No action needed", note: "Stock lasts 20 days", urgency: null, more_actions: 0, decision_id: null },
});
const response = (over: Partial<BoardResponse> = {}): BoardResponse => ({
  state: "ready", reason: null, run: { id: "run-1", completed_at: "2026-11-02T00:00:00Z", horizon_weeks: 12, source: "chronos" },
  advice: { updated_at: "2026-11-02T00:00:00Z", current: true, blocked_reason: null },
  summary: { order: 14, move: 3, excess: 22, needs_check: 5 },
  groups: { good: { count: 120, cards: [card("A1")] }, mid: { count: 300, cards: [card("B1")] }, low: { count: 180, cards: [card("C1")] }, new: { count: 0, cards: [] } },
  hybrid: null, hidden_no_stock_no_sales: 0, ...over,
});
const renderBoard = (route = "/", source?: BoardSource) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[route]}><ForecastBoard source={source} /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue(response()); api.xlsx.mockResolvedValue(undefined); });

it("shows the summary and three sections with counts", async () => {
  renderBoard();
  expect(await screen.findByRole("button", { name: "Order now 14" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Move between warehouses 3" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Too much stock 22" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Needs checking 5" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Good" })).toBeInTheDocument();
  expect(screen.getByText("120 SKUs, your fastest sellers")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Mid" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Low" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Too new to rank" })).not.toBeInTheDocument();
  expect(screen.getByText("Past sales")).toBeInTheDocument();
});

it("filters when a summary tile is pressed and clears when pressed again", async () => {
  renderBoard();
  const tile = await screen.findByRole("button", { name: "Order now 14" });
  await userEvent.setup().click(tile);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ filter: "order" })));
  expect(tile).toHaveAttribute("aria-pressed", "true");
  await userEvent.setup().click(tile);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ filter: null })));
});

it("searches and narrows to SKUs that need action", async () => {
  renderBoard();
  await screen.findByRole("heading", { name: "Good" });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search SKUs" }), { target: { value: "kurta" } });
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ search: "kurta" })));
  await userEvent.setup().click(screen.getByRole("checkbox", { name: "Only SKUs that need action" }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ needsAction: true })));
});

it("opens one group with paging and goes back", async () => {
  api.cards.mockResolvedValue({ group: "good", total: 120, offset: 0, limit: 24, cards: [card("A1"), card("A2")] });
  renderBoard();
  const section = (await screen.findByRole("heading", { name: "Good" })).closest("section") as HTMLElement;
  await userEvent.setup().click(within(section).getByRole("link", { name: "See all 120" }));
  expect(await screen.findByText("Product A2")).toBeInTheDocument();
  expect(api.cards).toHaveBeenCalledWith("good", 0, 24, expect.any(Object));
  expect(screen.getByText("1–24 of 120 SKUs")).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() => expect(api.cards).toHaveBeenLastCalledWith("good", 24, 24, expect.any(Object)));
  await userEvent.setup().click(screen.getByRole("link", { name: "Back to all groups" }));
  expect(await screen.findByRole("heading", { name: "Mid" })).toBeInTheDocument();
});

it.each([
  { name: "the search", changed: { search: "kurta" }, change: () => { fireEvent.change(screen.getByRole("searchbox", { name: "Search SKUs" }), { target: { value: "kurta" } }); } },
  { name: "the needs-action checkbox", changed: { needsAction: true }, change: () => userEvent.setup().click(screen.getByRole("checkbox", { name: "Only SKUs that need action" })) },
  { name: "a summary tile", changed: { filter: "order" }, change: () => userEvent.setup().click(screen.getByRole("button", { name: "Order now 14" })) },
])("goes back to the first page when $name changes", async ({ changed, change }) => {
  api.cards.mockResolvedValue({ group: "good", total: 120, offset: 0, limit: 24, cards: [card("A1")] });
  renderBoard("/?group=good&page=3");
  await waitFor(() => expect(api.cards).toHaveBeenCalledWith("good", 48, 24, expect.any(Object)));
  await change();
  await waitFor(() => expect(api.cards).toHaveBeenLastCalledWith("good", 0, 24, expect.objectContaining(changed)));
  expect(api.cards).not.toHaveBeenCalledWith("good", 48, 24, expect.objectContaining(changed));
  expect(screen.getByRole("link", { name: "Back to all groups" })).toBeInTheDocument();
});

it("does not show a backwards range when the page is past the end", async () => {
  api.cards.mockResolvedValue({ group: "good", total: 10, offset: 48, limit: 24, cards: [] });
  renderBoard("/?group=good&page=3");
  expect(await screen.findByText("No SKUs on this page (10 SKUs in all)")).toBeInTheDocument();
  expect(screen.queryByText(/49–10/)).not.toBeInTheDocument();
});

it("offers to update stale advice and reloads", async () => {
  api.get.mockResolvedValue(response({ advice: { updated_at: null, current: false, blocked_reason: "Advice hasn't been worked out for this forecast yet." } }));
  api.refresh.mockResolvedValue({ generated: 3 });
  renderBoard();
  expect(await screen.findByText("Advice hasn't been worked out for this forecast yet.")).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Update advice" }));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(api.refresh).toHaveBeenCalled();
});

it("says stock changed when advice is out of date without a blocker", async () => {
  api.get.mockResolvedValue(response({ advice: { updated_at: "2026-11-01T00:00:00Z", current: false, blocked_reason: null } }));
  renderBoard();
  expect(await screen.findByText("Stock has changed since this advice was made.")).toBeInTheDocument();
});

const old = { updated_at: "2026-10-01T00:00:00Z", current: false, blocked_reason: "The forecast is 20 days old. Refresh it to get advice.", forecast_too_old: true };

it("offers a forecast refresh instead of Update advice when the forecast is too old", async () => {
  api.get.mockResolvedValue(response({ advice: old }));
  const refresh = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ForecastBoard onRefreshForecast={refresh} /></MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.setup().click(await screen.findByRole("button", { name: "Refresh forecast" }));
  expect(refresh).toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Update advice" })).not.toBeInTheDocument();
  expect(api.refresh).not.toHaveBeenCalled();
});

it("points to Forecasts when this page cannot refresh the forecast", async () => {
  api.get.mockResolvedValue(response({ advice: old }));
  renderBoard();
  expect(await screen.findByRole("link", { name: "Go to Forecasts" })).toHaveAttribute("href", "/workspace/forecasts");
});

it("shows one list when there are too few SKUs to compare", async () => {
  api.get.mockResolvedValue(response({ state: "few_skus", groups: { all: { count: 3, cards: [card("A1")] } } }));
  renderBoard();
  expect(await screen.findByRole("heading", { name: "Not enough SKUs to compare yet" })).toBeInTheDocument();
});

it("reaches every SKU when there are too few to compare", async () => {
  api.get.mockResolvedValue(response({ state: "few_skus", groups: { all: { count: 9, cards: [card("A1")] } } }));
  renderBoard();
  expect(await screen.findByRole("link", { name: "See all 9" })).toBeInTheDocument();
});

it("explains an empty board and a failed load", async () => {
  api.get.mockResolvedValue(response({ state: "no_sales", reason: "Import sales from the last 90 days to rank your SKUs.", groups: {} }));
  renderBoard();
  expect(await screen.findByText("Import sales from the last 90 days to rank your SKUs.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to Integrations" })).toHaveAttribute("href", "/workspace/integrations");
});

it("offers a retry when the board fails", async () => {
  api.get.mockRejectedValue(new Error("offline"));
  renderBoard();
  expect(await screen.findByRole("button", { name: "Retry SKU board" })).toBeInTheDocument();
});

it("counts SKUs left off the board", async () => {
  api.get.mockResolvedValue(response({ hidden_no_stock_no_sales: 40 }));
  renderBoard();
  expect(await screen.findByText("40 SKUs have no stock and no recent sales, so they aren't shown.")).toBeInTheDocument();
});

it("downloads the list", async () => {
  renderBoard();
  await userEvent.setup().click(await screen.findByRole("button", { name: "Download list" }));
  expect(api.xlsx).toHaveBeenCalledWith("fashion");
});

it("asks for hybrid lines when given that source", async () => {
  renderBoard("/", "hybrid");
  await screen.findByRole("heading", { name: "Good" });
  expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ source: "hybrid" }));
});

it("stays on the hybrid source on See all, so every SKU is reachable", async () => {
  api.cards.mockResolvedValue({ group: "good", total: 120, offset: 0, limit: 24, cards: [card("A1")] });
  renderBoard("/?group=good", "hybrid");
  await waitFor(() => expect(api.cards).toHaveBeenCalledWith("good", 0, 24, expect.objectContaining({ source: "hybrid" })));
});

it("opens the pop-up on the same source as the board", async () => {
  renderBoard("/", "hybrid");
  await userEvent.setup().click(await screen.findByRole("button", { name: "Why this advice? Product A1" }));
  await waitFor(() => expect(api.why).toHaveBeenCalledWith("A1", "hybrid"));
});

it("explains a hybrid run with no normal forecast, because advice comes from that forecast", async () => {
  api.get.mockResolvedValue(response({ state: "no_forecast", reason: "Run a forecast to see how each SKU is doing.", groups: {} }));
  renderBoard("/", "hybrid");
  expect(await screen.findByText("Run a forecast to see how each SKU is doing.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to Forecasts" })).toHaveAttribute("href", "/workspace/forecasts");
});

it("leaves a missing forecast to the Forecasts page, which has its own empty state", async () => {
  api.get.mockResolvedValue(response({ state: "no_forecast", reason: "Run a forecast to see how each SKU is doing.", groups: {} }));
  const { container } = renderBoard();
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

it("stays silent when a hybrid run has not happened yet, because the page explains it", async () => {
  api.get.mockResolvedValue(response({ state: "no_hybrid_run", groups: {} }));
  const { container } = renderBoard("/", "hybrid");
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});
