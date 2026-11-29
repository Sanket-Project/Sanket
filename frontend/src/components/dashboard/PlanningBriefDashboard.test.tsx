import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  accept: vi.fn(),
  generate: vi.fn(),
  latest: vi.fn(),
  refresh: vi.fn(),
  confidence: vi.fn(),
  quality: vi.fn(),
  catalog: vi.fn(),
  timeseries: vi.fn(),
  topProducts: vi.fn(),
  coverage: vi.fn(),
  buyingSheet: vi.fn(),
}));
vi.mock("@/api/decisions", () => ({ decisionsApi: { list: api.decisions, accept: api.accept } }));
vi.mock("@/api/forecasts", () => ({
  forecastsApi: { generate: api.generate, latest: api.latest, refresh: api.refresh },
  forecastConfidenceApi: { list: api.confidence },
}));
vi.mock("@/api/dataQuality", () => ({ dataQualityApi: { report: api.quality } }));
vi.mock("@/api/integrations", () => ({ integrationsApi: { catalog: api.catalog } }));
vi.mock("@/api/salesAnalytics", () => ({ salesAnalyticsApi: { timeseries: api.timeseries, topProducts: api.topProducts } }));
vi.mock("@/api/inventory", () => ({ inventoryApi: { coverage: api.coverage } }));
vi.mock("@/api/buyingSheet", () => ({ buyingSheetApi: { get: api.buyingSheet } }));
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

const PLAN = {
  generated_at: "2026-10-26T00:00:00Z", forecast_run_id: "saved", forecast_completed_at: "2026-10-26T00:00:00Z",
  state: "ready", reason: null, coverage: { sheet_skus: 3, forecast_skus: 3, stock_skipped: 0, missing_variant: 0 },
  settings: { winning_count: 35, moderate_count: 100 }, horizon: 45, sample_data: false,
  winning: [], moderate: [], in_production: [], slow_moving: [],
  summary: { units_to_make: 640, demand: 900, from_stock: 200, from_on_order: 60, surplus: 0, articles_to_make: 3,
    colours_to_make: 5, sold_out_sizes: 2, low_sizes: 1, unknown_sizes: 0, cost: null, cost_currency: null,
    sizes_missing_cost: 4, cost_reason: "missing_cost" },
};

function happyPath() {
  api.buyingSheet.mockResolvedValue(PLAN);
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

const fact = (region: HTMLElement, label: string) => within(region).getByText(label).nextElementSibling as HTMLElement;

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

  it("leads with what we predict, in plain words", async () => {
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByRole("heading", { level: 3, name: "About 15 units will sell in the next 1 week" })).toBeInTheDocument();
    expect(within(predict).getByText("2 of 6 SKUs")).toBeInTheDocument();
    expect(within(predict).getByText("Not enough recorded history to compare.")).toBeInTheDocument();
    expect(within(predict).getByRole("button", { name: "Plan my next order" })).toBeInTheDocument();
  });

  it("orders the page as predict, act, then two folded checks", async () => {
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    const act = screen.getByRole("region", { name: "What to do about it" });
    const stock = screen.getByRole("heading", { level: 2, name: "Stock check" }).closest("details") as HTMLDetailsElement;
    const trust = screen.getByRole("heading", { level: 2, name: "Can you trust this forecast?" }).closest("details") as HTMLDetailsElement;
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(predict, act) && follows(act, stock) && follows(stock, trust)).toBe(true);
    expect(stock.open).toBe(false);
    expect(trust.open).toBe(false);
    expect(within(act).getByRole("region", { name: "Top decision" })).toBeInTheDocument();
    expect(within(act).getByRole("region", { name: "Stock at risk" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Headline figures" })).not.toBeInTheDocument();
  });

  it("never shows a predicted number when the saved forecast fails", async () => {
    api.latest.mockRejectedValue(new Error("down"));
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByRole("heading", { level: 3, name: "The saved forecast could not be loaded" })).toBeInTheDocument();
    expect(within(predict).queryByText(/will sell/)).not.toBeInTheDocument();
  });

  it("never says data is missing while it is still loading or when it failed to load", async () => {
    api.decisions.mockReturnValue(new Promise(() => {}));
    api.timeseries.mockReturnValue(new Promise(() => {}));
    api.latest.mockRejectedValue(new Error("503"));
    renderDashboard();
    const top = screen.getByRole("region", { name: "Top decision" });
    expect(fact(top, "Order action")).toHaveTextContent("Loading…");
    expect(fact(top, "Demand history")).toHaveTextContent("Loading…");
    await waitFor(() => expect(fact(top, "Forecast signal")).toHaveTextContent("Unavailable"));
    expect(top).not.toHaveTextContent(/None open|Needs data/);
  });

  it("says confidence is still being checked while it loads, not that there are no scores", async () => {
    api.confidence.mockReturnValue(new Promise(() => {}));
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    await within(predict).findByRole("heading", { level: 3, name: /About 15 units/ });
    expect(within(predict).getByText("Checking confidence…")).toBeInTheDocument();
    expect(predict).not.toHaveTextContent("No confidence scores yet");
  });

  it("only says No warnings when both checks ran and found nothing", async () => {
    const trustSummary = () => (screen.getByRole("heading", { level: 2, name: "Can you trust this forecast?" }).closest("summary") as HTMLElement);
    api.quality.mockReturnValue(new Promise(() => {}));
    const pending = renderDashboard();
    await screen.findByRole("region", { name: "What we predict" });
    expect(trustSummary()).toHaveTextContent("Checking…");
    expect(trustSummary()).not.toHaveTextContent("No warnings");
    pending.unmount();

    api.quality.mockRejectedValue(new Error("503"));
    api.confidence.mockResolvedValue({ industry: "fashion", run_id: "r", scored: 1, portfolio_confidence: 90, skus: [sku("a", "high")] });
    renderDashboard();
    await waitFor(() => expect(trustSummary()).toHaveTextContent("Some checks unavailable"));
    expect(trustSummary()).not.toHaveTextContent("No warnings");
  });

  it("refreshes the brief when quick actions asks it to", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[{ pathname: "/workspace", state: { refreshBrief: true } }]}><PlanningBriefDashboard /></MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(api.refresh).toHaveBeenCalled());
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

  it("removes the sales cards and their unused daily query and date selector", async () => {
    renderDashboard();
    await screen.findByText(/4 low-confidence SKUs/i);
    expect(screen.queryByRole("group", { name: "Sales (before returns)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Items sold" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Sales records" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Dashboard date range" })).not.toBeInTheDocument();
    expect(api.timeseries.mock.calls.every(([granularity]) => granularity === "week")).toBe(true);
  });

  it("keeps the best-seller period independent of forecast history", async () => {
    renderDashboard();
    await screen.findByText("Linen Shirt");
    fireEvent.change(screen.getByRole("combobox", { name: "Best-seller period" }), { target: { value: "year" } });
    await waitFor(() => expect(api.topProducts).toHaveBeenCalledWith("year", 5));
    expect(api.timeseries).toHaveBeenCalledWith("week", 84);
  });

  it("moves the old headline tiles into the forecast, the top decision and stock at risk", async () => {
    renderDashboard();
    await screen.findByText(/4 low-confidence SKUs/i);
    expect(screen.queryByRole("group", { name: "Headline figures" })).not.toBeInTheDocument();
    const top = screen.getByRole("region", { name: "Top decision" });
    expect(fact(top, "Orders due")).toHaveTextContent("0 · 0 units");
    expect(within(top).getByText("Revenue at risk")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Stock at risk" })).getByText("0")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Busiest day" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Data readiness" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("assistant")).not.toBeInTheDocument();
  });
  it("reads the forecast, then the three actions, then stock and data health", async () => {
    renderDashboard();
    await screen.findByText(/4 low-confidence SKUs/i);
    const order = ["What we predict", "What to do about it", "Buy plan", "Top decision", "Stock at risk", "Inventory snapshot", "Best selling products", "Data health"]
      .map((name) => screen.getByRole("region", { name }));
    for (let i = 1; i < order.length; i++) {
      expect(Boolean(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING), `${i}`).toBe(true);
    }
    const health = screen.getByRole("region", { name: "Data health" });
    expect(within(health).getByRole("link", { name: /Data warnings/i })).toHaveAttribute("href", "/workspace/data-quality");
  });
  it("does not present pending orders as zero", async () => {
    api.decisions.mockReturnValue(new Promise(() => {}));
    renderDashboard();
    const orders = fact(screen.getByRole("region", { name: "Top decision" }), "Orders due");
    expect(orders).toHaveTextContent("Loading…");
    expect(orders).not.toHaveTextContent(/\b0\b/);
    expect(within(screen.getByRole("region", { name: "Stock at risk" })).getByText("Loading…")).toBeInTheDocument();
  });
  it("keeps the recommendation review and acceptance working in fashion planning", async () => {
    const decisions = await api.decisions();
    api.decisions.mockResolvedValue({ ...decisions, decisions: [{ id: "order-1", sku_id: "a", sku_code: "PRD-1",
      headline: "Order 20 units", recommended_units: 20, reasons: [{ code: "cover", text: "Stock runs out before delivery" }],
      inputs: { days_of_cover: 3, lead_time_days: 10, service_level: 0.95 }, economics: { revenue_protected: 500 } }],
      totals: { ...decisions.totals, purchase_orders: 1, units_to_order: 20, critical: 1, revenue_protected: 500 } });
    api.accept.mockResolvedValue({});
    renderDashboard();
    const top = screen.getByRole("region", { name: "Top decision" });
    expect(await within(top).findByText("Order 20 units")).toBeInTheDocument();
    expect(within(top).getByText("Stock runs out before delivery")).toBeInTheDocument();
    expect(within(top).getByRole("link", { name: "Review order" })).toHaveAttribute("href", "/workspace/decisions");
    expect(fact(top, "Orders due")).toHaveTextContent("1 · 20 units");
    expect(within(screen.getByRole("region", { name: "Stock at risk" })).getByText("1")).toBeInTheDocument();
    fireEvent.click(within(top).getByRole("button", { name: "Accept recommendation" }));
    await waitFor(() => expect(api.accept).toHaveBeenCalledWith("order-1"));
  });
  it("keeps missing-price and confidence failures visible where they are reported", async () => {
    const decisions = await api.decisions();
    api.decisions.mockResolvedValue({ ...decisions, totals: { ...decisions.totals, revenue_protected: null } });
    api.confidence.mockRejectedValue(new Error("503"));
    renderDashboard();
    const top = screen.getByRole("region", { name: "Top decision" });
    expect(await within(top).findByText("Needs a unit price for every open order")).toBeInTheDocument();
    expect(fact(top, "Revenue at risk")).toHaveTextContent("Unavailable");
    expect(fact(top, "Revenue at risk")).not.toHaveTextContent(/\b0\b/);
    const predict = screen.getByRole("region", { name: "What we predict" });
    expect(await within(predict).findByText("Confidence could not be loaded")).toBeInTheDocument();
    const health = screen.getByRole("region", { name: "Data health" });
    expect(await within(health).findByText("Data readiness unavailable")).toBeInTheDocument();
  });
  it("says the expected total once, in the headline, without a second demand card", async () => {
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByText(/we expect about/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Expected demand" })).not.toBeInTheDocument();
    expect(screen.queryByText("Expected total")).not.toBeInTheDocument();
  });
  it("headlines expected demand and only compares it with recorded weeks that exist", async () => {
    renderDashboard();
    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByRole("heading", { level: 3, name: /About 15 units/ })).toBeInTheDocument();
    expect(within(predict).getByText("Not enough recorded history to compare.")).toBeInTheDocument();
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

  it("shows the forecast as unavailable when it fails, and says why only once", async () => {
    api.latest.mockRejectedValue(new Error("503"));

    renderDashboard();

    const predict = await screen.findByRole("region", { name: "What we predict" });
    const heading = await within(predict).findByRole("heading", { level: 3, name: "The saved forecast could not be loaded" });
    expect(heading.textContent).not.toMatch(/\d/);
    expect(await screen.findAllByText(/No substitute prediction is shown/)).toHaveLength(1);
  });
  it("says the first forecast is being made instead of asking for data", async () => {
    api.latest.mockResolvedValue({ stale: true, forecast: null, refresh: { id: "job", status: "running", industry: "fashion" } });

    renderDashboard();

    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByRole("heading", { level: 3, name: "Your first forecast is being made" })).toBeInTheDocument();
    expect(predict).not.toHaveTextContent(/Upload sales history|No forecast yet/);
  });
  it("says a failed forecast run is unavailable, not that there is no data", async () => {
    api.latest.mockResolvedValue({ stale: true, forecast: null, refresh: { id: "job", status: "failed", error: "ML service down", industry: "fashion" } });
    api.refresh.mockRejectedValue(new Error("ML service down"));

    renderDashboard();

    const predict = await screen.findByRole("region", { name: "What we predict" });
    const heading = await within(predict).findByRole("heading", { level: 3, name: "The forecast could not be generated" });
    expect(heading.textContent).not.toMatch(/\d/);
    expect(predict).not.toHaveTextContent(/Upload sales history|No forecast yet/);
  });
  it("says recorded history is unavailable instead of too short when it fails to load", async () => {
    api.timeseries.mockRejectedValue(new Error("503"));

    renderDashboard();

    const predict = await screen.findByRole("region", { name: "What we predict" });
    expect(await within(predict).findByText("Recorded history unavailable to compare.")).toBeInTheDocument();
    expect(predict).not.toHaveTextContent("Not enough recorded history");
  });
  it("keeps one heading outline: numbered steps and folded checks at h2, their cards at h3", async () => {
    renderDashboard();
    await screen.findByText(/4 low-confidence SKUs/i);
    for (const name of ["What we predict", "What to do about it", "Stock check", "Can you trust this forecast?"])
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    for (const name of ["Buy plan", "Top decision", "Stock at risk", "Inventory snapshot", "Best selling products", "Data health"])
      expect(screen.getByRole("heading", { level: 3, name })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: /About 15 units/ })).toBeInTheDocument();
  });
  it("shows stockout risk as unavailable when decisions cannot be loaded", async () => {
    api.decisions.mockRejectedValue(new Error("503"));

    renderDashboard();

    const card = await screen.findByRole("region", { name: "Stock at risk" });
    await waitFor(() => expect(card).toHaveTextContent("Unavailable"));
    expect(card).toHaveTextContent("Decisions could not be loaded");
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

  it("answers what to buy in its own card, from the Buying sheet", async () => {
    renderDashboard();
    const plan = await screen.findByRole("region", { name: "Buy plan" });
    expect(await within(plan).findByText(/640 units to make/)).toBeInTheDocument();
    expect(plan).toHaveTextContent("2 sizes sold out and still selling");
    expect(api.buyingSheet).toHaveBeenCalledWith(45);
  });

  it("says the buy plan is ready instead of asking for data it already has", async () => {
    renderDashboard();
    expect(await screen.findByText("See the buy plan for what to make. Decisions appear after Recompute.")).toBeInTheDocument();
    expect(screen.queryByText("Add sales history and stock to prepare your next order.")).not.toBeInTheDocument();
  });

  it("does not ask for data when the buy plan is ready with nothing to make", async () => {
    api.buyingSheet.mockResolvedValue({ ...PLAN, summary: { ...PLAN.summary, units_to_make: 0, articles_to_make: 0, sold_out_sizes: 0 } });
    renderDashboard();
    expect(await screen.findByText("See the buy plan for what to make. Decisions appear after Recompute.")).toBeInTheDocument();
  });

  it("still asks for data when there is no buy plan", async () => {
    api.buyingSheet.mockResolvedValue({ ...PLAN, state: "no_sales", reason: "Import item-level sales.", summary: null });
    renderDashboard();
    expect(await screen.findByText("Add sales history and stock to prepare your next order.")).toBeInTheDocument();
  });

  it("keeps the empty top decision concise without a sample product image", async () => {
    renderDashboard();
    const top = await screen.findByRole("region", { name: "Top decision" });
    expect(await within(top).findByText(/has not produced an auditable action/)).toBeInTheDocument();
    expect(screen.queryByAltText("fashion catalogue product")).not.toBeInTheDocument();
  });
  it("says decisions are unavailable when they fail to load, not that none are open", async () => {
    api.decisions.mockRejectedValue(new Error("503"));

    renderDashboard();

    expect(await screen.findByRole("alert")).toHaveTextContent(/decisions could not be loaded/i);
    const top = screen.getByRole("region", { name: "Top decision" });
    expect(fact(top, "Orders due")).toHaveTextContent("Unavailable");
    expect(screen.queryByText("No open order decision currently requires approval.")).not.toBeInTheDocument();
    expect(within(top).getByText("Order decisions could not be loaded. Use Refresh brief to retry.")).toBeInTheDocument();
    expect(within(top).queryByText(/Decisions appear after Recompute/)).not.toBeInTheDocument();
  });
  it("shows unavailable rather than zero when the data-quality check fails", async () => {
    api.quality.mockRejectedValue(new Error("503"));

    renderDashboard();

    await screen.findByRole("link", { name: /Data warnings/i });
    await waitFor(() => expect(screen.getByTestId("summary-data-warnings")).toHaveTextContent("Unavailable"));
  });

  it("refreshes every dependent panel together", async () => {
    renderDashboard();
    await screen.findByText(/4 low-confidence SKUs/i);
    const before = { quality: api.quality.mock.calls.length, coverage: api.coverage.mock.calls.length,
      confidence: api.confidence.mock.calls.length };

    fireEvent.click(screen.getByRole("button", { name: /refresh brief/i }));

    await waitFor(() => {
      expect(api.quality.mock.calls.length).toBeGreaterThan(before.quality);
      expect(api.coverage.mock.calls.length).toBeGreaterThan(before.coverage);
      expect(api.confidence.mock.calls.length).toBeGreaterThan(before.confidence);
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

  it("counts the whole open queue, not the page it loaded", async () => {
    const decisions = await api.decisions();
    api.decisions.mockResolvedValue({ ...decisions, count: 1, total: 25, decisions: [{ id: "order-1", sku_id: "a", sku_code: "PRD-1",
      headline: "Order 20 units", recommended_units: 20, reasons: [], inputs: {}, economics: {} }] });
    renderDashboard();
    expect(await screen.findByText(/25 decisions need you/)).toBeInTheDocument();
  });

  it("does not ask for sales history the workspace already has", async () => {
    api.latest.mockResolvedValue({ stale: true, refresh: null, forecast: null });
    renderDashboard();
    expect(await screen.findByText("Your sales history is in. The first forecast starts on its own — open Forecasts to watch it or start it now.")).toBeInTheDocument();
    expect(screen.queryByText("Upload sales history to begin.")).not.toBeInTheDocument();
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

it("does not show the system readiness strip or the AI planning summary", async () => {
  happyPath();
  renderDashboard();
  expect(await screen.findByText("Orders due")).toBeInTheDocument();
  expect(screen.queryByText("System readiness")).not.toBeInTheDocument();
  expect(screen.queryByText(/AI planning summary/i)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Generate AI summary" })).not.toBeInTheDocument();
  expect(api.catalog).not.toHaveBeenCalled();
});

it("keeps the dashboard loadable on Safari before 16.4, which cannot parse regex lookbehind", () => {
  const source = readFileSync("src/components/dashboard/PlanningBriefDashboard.tsx", "utf8");
  expect(source).not.toMatch(/\(\?<[=!]/);
});
