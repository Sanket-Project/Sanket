import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { weeklyHistory } from "@/components/dashboard/dashboardData";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const api = vi.hoisted(() => ({
  decisions: vi.fn(),
  generate: vi.fn(),
  latest: vi.fn(),
  refresh: vi.fn(),
  confidence: vi.fn(),
  quality: vi.fn(),
  catalog: vi.fn(),
  timeseries: vi.fn(),
  topProducts: vi.fn(),
  coverage: vi.fn(),
}));
vi.mock("@/api/decisions", () => ({ decisionsApi: { list: api.decisions, accept: vi.fn() } }));
vi.mock("@/api/forecasts", () => ({
  forecastsApi: { generate: api.generate, latest: api.latest, refresh: api.refresh },
  forecastConfidenceApi: { list: api.confidence },
}));
vi.mock("@/api/dataQuality", () => ({ dataQualityApi: { report: api.quality } }));
vi.mock("@/api/integrations", () => ({ integrationsApi: { catalog: api.catalog } }));
vi.mock("@/api/salesAnalytics", () => ({ salesAnalyticsApi: { timeseries: api.timeseries, topProducts: api.topProducts } }));
vi.mock("@/api/inventory", () => ({ inventoryApi: { coverage: api.coverage } }));
vi.mock("@/components/dashboard/WhatsAppStatus", () => ({ WhatsAppStatus: () => null }));
// The chat has its own tests (Interactive.test.tsx); here only its placement matters.
vi.mock("@/components/ai/DataChat", () => ({ DataChat: ({ variant }: { variant?: string }) => <div data-testid="assistant" data-variant={variant} /> }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { PlanningBriefDashboard } from "@/components/dashboard/PlanningBriefDashboard";

const WEEKLY = {
  granularity: "week", current_bucket: "2026-10-26", currency: "INR", currencies: ["INR"],
  series: [
    { bucket: "2026-10-12", units_sold: 12 },
    { bucket: "2026-10-19", units_sold: 0 },
    { bucket: "2026-10-26", units_sold: 2 },
  ],
};
// 12 Oct and 19 Oct are Mondays, 13 Oct a Tuesday; 26 Oct is today and still filling up.
const DAILY = {
  granularity: "day", lookback_days: 90, current_bucket: "2026-10-26", currency: "INR", currencies: ["INR"],
  previous_period: { period_start: "2026-07-14", period_end: "2026-10-12", units_sold: 20, transactions: 4, gross_revenue: 1000, currency: "INR", revenue_by_currency: { INR: 1000 } },
  series: [
    { bucket: "2026-10-12", units_sold: 10, transactions: 2, gross_revenue: 500, net_revenue: 500 },
    { bucket: "2026-10-13", units_sold: 30, transactions: 3, gross_revenue: 1500, net_revenue: 1500 },
    { bucket: "2026-10-19", units_sold: 20, transactions: 3, gross_revenue: 1000, net_revenue: 1000 },
    { bucket: "2026-10-26", units_sold: 5, transactions: 1, gross_revenue: 250, net_revenue: 250 },
  ],
};

const sku = (id: string, band: string, lead_time_assumed = false) => ({ sku_id: id, sku_code: id, band, lead_time_assumed });

function happyPath() {
  api.decisions.mockResolvedValue({
    industry: "fashion", status: "open", count: 0, decisions: [],
    totals: { purchase_orders: 0, units_to_order: 0, capital_committed: 0,
      working_capital_released_vs_baseline: 0, revenue_protected: 0, money_complete: true,
      critical: 0, currency: "INR" },
  });
  api.latest.mockResolvedValue({ stale: false, refresh: null, forecast: { run_id: "saved", completed_at: "2026-10-26T00:00:00Z", age_seconds: 7200, horizon_weeks: 12, rows: [
    { sku_id: "a", forecast_date: "2026-10-26", p10: 8, p50: 10, p90: 12 },
    { sku_id: "b", forecast_date: "2026-10-26", p10: 4, p50: 5, p90: 6 },
  ] } });
  api.refresh.mockResolvedValue({ stale: true, refresh: { id: "job", status: "pending" } });
  api.confidence.mockResolvedValue({
    industry: "fashion", run_id: "r", scored: 6, portfolio_confidence: 78,
    skus: [sku("a", "high"), sku("b", "high"), sku("c", "low"), sku("d", "low"),
      sku("e", "insufficient"), sku("f", "low")],
  });
  api.quality.mockResolvedValue({ issues_found: 2, critical: 1, warnings: 1, findings: [] });
  api.catalog.mockResolvedValue({ connected: 1, total: 42, live: 6, groups: [] });
  api.timeseries.mockImplementation(async (granularity: string) => granularity === "day" ? DAILY : WEEKLY);
  api.topProducts.mockResolvedValue({ industry: "fashion", period: "month", products: [
    { sku_id: "a", sku_code: "PRD-1", product_name: "Linen Shirt", units_sold: 40, gross_revenue: 4000, currency: "INR", returns: 2 },
  ] });
  api.coverage.mockResolvedValue({ skus: [
    { sku_id: "a", lead_time_assumed: true, sku_wide: { status: "unknown", cover_days: null } }, { sku_id: "b", lead_time_assumed: true, sku_wide: { status: "unknown", cover_days: null } },
    { sku_id: "c", lead_time_assumed: false, sku_wide: { status: "unknown", cover_days: null } },
  ] });
}

const renderDashboard = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><PlanningBriefDashboard /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("weeklyHistory (deep audit F4, F5)", () => {
  it("keeps complete weeks, including zero weeks, and drops the partial current week", () => {
    expect(weeklyHistory({
      current_bucket: "2026-10-26",
      series: [
        { bucket: "2026-10-05", units_sold: null },
        { bucket: "2026-10-12", units_sold: 12 },
        { bucket: "2026-10-19", units_sold: 0 },
        { bucket: "2026-10-26", units_sold: 2 },
      ],
    })).toEqual([
      { date: "2026-10-05", actual: null },
      { date: "2026-10-12", actual: 12 },
      { date: "2026-10-19", actual: 0 },
    ]);
  });
});

describe("PlanningBriefDashboard", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    happyPath();
  });

  it("marks the dashboard's saved forecast as stale while new data is being processed", async () => {
    const saved = await api.latest();
    api.latest.mockResolvedValue({ ...saved, stale: true,
      refresh: { id: "refresh", status: "running", industry: "fashion" } });
    renderDashboard();
    expect(await screen.findByText(/Saved forecast is out of date/)).toBeInTheDocument();
  });

  it("charts weekly actuals against the weekly forecast, labelled per week", async () => {
    renderDashboard();

    await screen.findByText("units / week");
    expect(api.timeseries).toHaveBeenCalledWith("week", 84);
  });

  it("shows sales cards for the chosen range with the change against the previous period", async () => {
    renderDashboard();

    const units = await screen.findByRole("group", { name: "Items sold" });
    expect(await within(units).findByText("65")).toBeInTheDocument();
    expect(within(units).getByText(/225\.0%/)).toBeInTheDocument();
    expect(within(units).getByText("vs previous period")).toBeInTheDocument();
    const records = screen.getByRole("group", { name: "Sales records" });
    expect(within(records).getByText("9")).toBeInTheDocument();
    expect(within(records).getByText(/125\.0%/)).toBeInTheDocument();
    expect(api.timeseries).toHaveBeenCalledWith("day", 90);
  });

  it("reloads the sales cards when the date range changes", async () => {
    renderDashboard();
    await screen.findByRole("group", { name: "Items sold" });

    fireEvent.change(screen.getByRole("combobox", { name: "Dashboard date range" }), { target: { value: "30" } });

    await waitFor(() => expect(api.timeseries).toHaveBeenCalledWith("day", 30));
  });

  it("says sales are unavailable when the daily history fails, not zero", async () => {
    api.timeseries.mockImplementation(async (granularity: string) => {
      if (granularity === "day") throw new Error("503");
      return WEEKLY;
    });

    renderDashboard();

    const units = await screen.findByRole("group", { name: "Items sold" });
    await waitFor(() => expect(units).toHaveTextContent("Unavailable"));
    expect(units).not.toHaveTextContent(/\b0\b/);
  });

  it("names the busiest weekday from complete recorded days only", async () => {
    renderDashboard();

    const card = await screen.findByRole("group", { name: "Busiest day" });
    expect(await within(card).findByText(/Tue is your busiest day.*30 units a day on average/)).toBeInTheDocument();
    // Monday averages the two complete Mondays (10 and 20), not today's partial 5.
    expect(within(card).getByText("Mon: 15 units a day on average")).toBeInTheDocument();
  });

  it("headlines expected demand and only compares it with recorded weeks that exist", async () => {
    renderDashboard();

    const card = await screen.findByRole("group", { name: "Expected demand" });
    expect(await within(card).findByText("15")).toBeInTheDocument();
    expect(within(card).getByText(/Not enough recorded history to compare/)).toBeInTheDocument();
  });

  it("lists the best-selling products with units, sales and returns", async () => {
    renderDashboard();

    expect((await screen.findAllByText("Linen Shirt")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("PRD-1").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/2 returned/).length).toBeGreaterThan(0);
  });

  it("says the best-seller list is unavailable when it fails, not that nothing sold", async () => {
    api.topProducts.mockRejectedValue(new Error("503"));

    renderDashboard();

    expect(await screen.findByText("Product sales unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No sales recorded for this period")).not.toBeInTheDocument();
  });

  it("places the AI assistant as a card on the dashboard", async () => {
    renderDashboard();

    expect(await screen.findByTestId("assistant")).toHaveAttribute("data-variant", "card");
  });

  it("shows stockout risk as unavailable when decisions cannot be loaded", async () => {
    api.decisions.mockRejectedValue(new Error("503"));

    renderDashboard();

    const card = await screen.findByRole("group", { name: "Stockout risk" });
    await waitFor(() => expect(card).toHaveTextContent("Unavailable"));
  });

  it("does not call summed per-SKU bounds a calibrated portfolio range", async () => {
    renderDashboard();

    expect(await screen.findByText(/sum of per-SKU P10–P90 ranges/i)).toBeInTheDocument();
    expect(screen.queryByText(/the light band shows the plausible range/i)).not.toBeInTheDocument();
  });

  it("shows what the confidence and warning figures are made of", async () => {
    renderDashboard();

    const lowConfidence = await screen.findByRole("link", { name: /4 low-confidence SKUs/i });
    expect(lowConfidence).toHaveAttribute("href", "/workspace/forecasts");
    expect(screen.getByRole("link", { name: /1 critical data issue/i })).toHaveAttribute("href", "/workspace/data-quality");
    expect(screen.getByText(/2 SKUs use an assumed lead time/i)).toBeInTheDocument();
    expect(screen.getByText(/not a held-out accuracy score/i)).toBeInTheDocument();
  });

  it("places confidence once in a labelled summary with its band and reasons", async () => {
    renderDashboard();

    const field = await screen.findByRole("group", { name: "Forecast confidence" });
    expect(await within(field).findByText("78 / 100")).toBeInTheDocument();
    expect(within(field).getByText("Moderate")).toBeInTheDocument();
    expect(within(field).getByRole("link", { name: "View reasons" })).toHaveAttribute("href", "/workspace/forecasts");
    expect(screen.queryByText("78% confidence")).not.toBeInTheDocument();
    expect(screen.getAllByText("Forecast confidence")).toHaveLength(1);
  });

  it("keeps a zero confidence score visible instead of hiding it", async () => {
    api.confidence.mockResolvedValue({ industry: "fashion", scored: 1, portfolio_confidence: 0, skus: [] });
    renderDashboard();
    const field = await screen.findByRole("group", { name: "Forecast confidence" });
    expect(await within(field).findByText("0 / 100")).toBeInTheDocument();
    expect(within(field).getByText("Low")).toBeInTheDocument();
  });

  it("explains missing confidence without showing a made-up score or band", async () => {
    api.confidence.mockResolvedValue({ industry: "fashion", run_id: null, scored: 0, reason: "No completed forecast run", skus: [] });
    renderDashboard();
    const field = await screen.findByRole("group", { name: "Forecast confidence" });
    expect(await within(field).findByText("Not scored")).toBeInTheDocument();
    expect(within(field).getByText("No completed forecast run")).toBeInTheDocument();
    expect(within(field).queryByText("Low")).not.toBeInTheDocument();
  });

  it("keeps the empty planning card concise without a sample product image", async () => {
    renderDashboard();
    expect(await screen.findByRole("heading", { name: "Review demand and stock" })).toBeInTheDocument();
    expect(screen.queryByAltText("fashion catalogue product")).not.toBeInTheDocument();
  });

  it("says decisions are unavailable when they fail to load, not that none are open", async () => {
    api.decisions.mockRejectedValue(new Error("503"));

    renderDashboard();

    expect(await screen.findByRole("alert")).toHaveTextContent(/decisions could not be loaded/i);
    expect(screen.getByText("Orders due").parentElement).toHaveTextContent("Unavailable");
    expect(screen.queryByText("No open order decision currently requires approval.")).not.toBeInTheDocument();
  });

  it("shows unavailable rather than zero when the data-quality check fails", async () => {
    api.quality.mockRejectedValue(new Error("503"));

    renderDashboard();

    await screen.findByText("Data warnings");
    await waitFor(() => expect(screen.getByTestId("summary-data-warnings")).toHaveTextContent("Unavailable"));
  });

  it("refreshes every dependent panel together", async () => {
    renderDashboard();
    await screen.findByText(/4 low-confidence SKUs/i);
    const before = { quality: api.quality.mock.calls.length, coverage: api.coverage.mock.calls.length,
      confidence: api.confidence.mock.calls.length, catalog: api.catalog.mock.calls.length };

    fireEvent.click(screen.getByRole("button", { name: /refresh brief/i }));

    await waitFor(() => {
      expect(api.quality.mock.calls.length).toBeGreaterThan(before.quality);
      expect(api.coverage.mock.calls.length).toBeGreaterThan(before.coverage);
      expect(api.confidence.mock.calls.length).toBeGreaterThan(before.confidence);
      expect(api.catalog.mock.calls.length).toBeGreaterThan(before.catalog);
    });
  });

  it("keeps the saved forecast visible and reports when a later read fails", async () => {
    renderDashboard();
    await screen.findByText(/Generated 2 hours ago/);
    api.latest.mockRejectedValue(new Error("Saved forecast read failed"));
    fireEvent.click(screen.getByRole("button", { name: /refresh brief/i }));
    expect(await screen.findByText(/Saved forecast read failed/)).toBeInTheDocument();
    expect(screen.getByText(/Generated 2 hours ago/)).toBeInTheDocument();
  });
});

it("loads the persisted portfolio summary and age without generating on every visit", async () => {
  Object.values(api).forEach((fn) => fn.mockReset());
  happyPath();
  renderDashboard();
  expect(await screen.findByText(/Generated 2 hours ago/)).toBeInTheDocument();
  expect(api.latest).toHaveBeenCalledWith({ view: "summary", offset: 0, limit: 6 });
  expect(api.generate).not.toHaveBeenCalled();
});

it("offers an optional grounded summary above the existing planning metrics", async () => {
  happyPath();
  renderDashboard();
  expect(await screen.findByRole("complementary", { name: "AI summary" })).toBeInTheDocument();
  expect(screen.getByText("Orders due")).toBeInTheDocument();
});

it("retains a generated summary when unchanged source data is polled again", async () => {
  const { aiApi } = await import("@/api/ai");
  const summary = vi.spyOn(aiApi, "summary").mockResolvedValue({ state: "success", blocks: [{ text: "Stable summary", kind: "fact", sources: [] }] });
  happyPath();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><PlanningBriefDashboard /></MemoryRouter></QueryClientProvider>);
  await screen.findByText(/4 low-confidence SKUs/i);
  fireEvent.click(screen.getByRole("button", { name: "Generate AI summary" }));
  await screen.findByText("Stable summary");
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["data-quality"] });
    // React Query batches observer notifications on the next timer turn.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(screen.getByText("Stable summary")).toBeInTheDocument();
  summary.mockRestore();
});
