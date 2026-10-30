import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SalesBucket, SalesSummaryResponse } from "@/api/salesAnalytics";
import { useCurrencyStore } from "@/stores/currency";
import { useAuthStore } from "@/stores/auth";

const api = vi.hoisted(() => ({
  summary: vi.fn(),
  timeseries: vi.fn(),
  topProducts: vi.fn(),
  branches: vi.fn(),
  deleteAll: vi.fn(),
}));
const reports = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", () => ({ apiClient: { get: reports } }));

vi.mock("@/api/salesAnalytics", () => ({ salesAnalyticsApi: api }));
vi.mock("@/hooks/useWebSocket", () => ({ useWebSocket: () => ({ subscribe: () => () => {} }) }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/components/realtime/LiveIndicator", () => ({ LiveIndicator: () => null }));

import { SalesAnalyticsPage } from "@/pages/SalesAnalytics";

const bucket = (over: Partial<SalesBucket>): SalesBucket => ({
  units_sold: 3,
  gross_revenue: 0,
  net_revenue: 0,
  returns: 0,
  transactions: 1,
  period_start: "2026-01-01T00:00:00Z",
  revenue_delta: null,
  units_delta: null,
  currency: "INR",
  revenue_by_currency: {},
  ...over,
});

const summary = (b: SalesBucket, currency: string | null, currencies: string[]): SalesSummaryResponse => ({
  industry: "fashion",
  as_of: "2026-10-26T00:00:00Z",
  today: b,
  week: b,
  month: b,
  year: b,
  currency,
  currencies,
});

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SalesAnalyticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("Sales analytics currency (audit F03)", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    api.branches.mockResolvedValue({ branches: [], unassigned_records: 0 });
    reports.mockResolvedValue({ data: { status: "unavailable", report: null } });
    act(() => useCurrencyStore.setState({ display: "INR", manualRate: null }));
    api.timeseries.mockResolvedValue({ industry: "fashion", granularity: "month", lookback_days: 365,
      currency: "INR", currencies: ["INR"], series: [] });
  });

  it("shows an INR total as the same INR total, not 83x larger", async () => {
    api.summary.mockResolvedValue(
      summary(bucket({ gross_revenue: 13091162, revenue_by_currency: { INR: 13091162 } }), "INR", ["INR"]),
    );
    api.topProducts.mockResolvedValue({ industry: "fashion", period: "year", products: [
      { sku_id: "1", sku_code: "KURTI-M", product_name: "Kurti", units_sold: 3,
        gross_revenue: 500000, currency: "INR", returns: 0 },
    ] });

    renderPage();

    expect((await screen.findAllByText("₹1,30,91,162")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/1,08,65,66,446/)).not.toBeInTheDocument();
    expect(await screen.findByText("₹5,00,000")).toBeInTheDocument();
  });

  it("lists each currency instead of adding rupees to dollars", async () => {
    api.summary.mockResolvedValue(
      summary(bucket({ gross_revenue: null, revenue_by_currency: { INR: 1000, USD: 50 } }), null, ["INR", "USD"]),
    );
    api.topProducts.mockResolvedValue({ industry: "fashion", period: "year", products: [] });

    renderPage();

    expect((await screen.findAllByText(/₹1,000 · \$50/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/mixed currencies/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/1,050/)).not.toBeInTheDocument();
  });

  it("shows a recoverable report error instead of claiming missing reports are zero sales", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    reports.mockRejectedValue(new Error("network failure"));
    renderPage();
    expect(await screen.findByRole("button", { name: "Retry reports" })).toBeInTheDocument();
    expect(screen.queryByText("Today · live feed")).not.toBeInTheDocument();
  });

  it("provides an explicit comparison period and labels deltas against that baseline", async () => {
    api.summary.mockResolvedValue(summary(bucket({ revenue_delta: 0.25, units_delta: -0.1 }), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    renderPage();

    expect(await screen.findByLabelText("Sales date range")).toBeInTheDocument();
    expect(screen.getByText(/Comparisons use the same elapsed time/)).toBeInTheDocument();
    expect(screen.getAllByText(/vs the same elapsed period last year/i).length).toBeGreaterThan(0);
  });

  it("honors the full selected history without silently capping daily charts", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    renderPage();
    expect(await screen.findByRole("heading", { name: "Sales Analytics" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Sales performance overview" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("radio", { name: "Daily" }));
    expect(api.timeseries).toHaveBeenLastCalledWith("day", 365);
    fireEvent.change(screen.getByLabelText("Sales date range"), { target: { value: "90" } });
    expect(await screen.findByText("Last 90 days", { selector: "option" })).toBeInTheDocument();
    expect(api.branches).toHaveBeenLastCalledWith(90, "day");
  });

  it("labels transaction locations as locations, not verified branches", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    api.branches.mockResolvedValue({ branches: [{ name: "North", gross_revenue: 1000, units_sold: 10, currency: "INR", revenue_by_currency: { INR: 1000 } }], unassigned_records: 2 });
    renderPage();
    expect(await screen.findByRole("region", { name: "Sales by location" })).toBeInTheDocument();
    expect(screen.getByText(/2 records have no location name/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sales by branch" })).not.toBeInTheDocument();
  });

  it("does not fabricate zero sales when the summary request fails", async () => {
    api.summary.mockRejectedValue(new Error("offline"));
    renderPage();
    expect(await screen.findByRole("button", { name: "Retry sales" })).toBeInTheDocument();
    expect(screen.queryByText("No returns today")).not.toBeInTheDocument();
  });

  it("keeps missing chart history distinct from a recorded zero", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    api.timeseries.mockResolvedValue({ currencies: [], currency: null, series: [
      { bucket: "2026-09-01", units_sold: null, gross_revenue: null, net_revenue: null },
    ] });
    renderPage();
    expect(await screen.findByText("No sales history for this date range")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sales by branch" })).not.toBeInTheDocument();
  });

  it("keeps the page heading when every sales source is unavailable", async () => {
    reports.mockRejectedValue(new Error("offline"));
    renderPage();
    expect(await screen.findByRole("button", { name: "Retry reports" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sales Analytics" })).toBeInTheDocument();
  });

  it("offers chart grouping as a single-choice control", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: "Chart grouping" });
    expect(within(group).getByRole("radio", { name: "Monthly" })).toHaveAttribute("aria-checked", "true");
  });

  it("explains change using the last two completed chart periods", async () => {
    api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
    api.topProducts.mockResolvedValue({ products: [] });
    api.timeseries.mockResolvedValue({ currencies: ["INR"], currency: "INR", current_bucket: "2026-10-01", series: [
      { bucket: "2026-08-01", units_sold: 2, gross_revenue: 1000 },
      { bucket: "2026-09-01", units_sold: 3, gross_revenue: 1500 },
      { bucket: "2026-10-01", units_sold: 1, gross_revenue: 100 },
    ] });
    renderPage();
    expect(await screen.findByText(/Sales rose 50.0% in Sep 2026 compared with Aug 2026/)).toBeInTheDocument();
  });
});

describe("Sales Analytics overview", () => {
  const previous = { period_start: "2026-05-01", period_end: "2026-08-01", units_sold: 4, transactions: 3,
    gross_revenue: 2000, currency: "INR", revenue_by_currency: { INR: 2000 } };
  const trend = (over: Record<string, unknown> = {}) => ({
    industry: "fashion", granularity: "month", lookback_days: 365, currency: "INR", currencies: ["INR"],
    current_bucket: "2026-10-01", previous_period: previous, series: [
      { bucket: "2026-08-01", units_sold: 2, gross_revenue: 1000, transactions: 1 },
      { bucket: "2026-09-01", units_sold: 3, gross_revenue: 1500, transactions: 2 },
      { bucket: "2026-10-01", units_sold: 1, gross_revenue: 100, transactions: 1 },
    ], ...over });
  const card = (name: string) => screen.findByRole("group", { name });

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    reports.mockResolvedValue({ data: { status: "unavailable", report: null } });
    api.branches.mockResolvedValue({ branches: [], unassigned_records: 0 });
    api.topProducts.mockResolvedValue({ industry: "fashion", period: "year", products: [] });
    api.summary.mockResolvedValue(summary(bucket({ revenue_delta: 0.25 }), "INR", ["INR"]));
    act(() => useCurrencyStore.setState({ display: "INR", manualRate: null }));
  });

  it("introduces the page as Sales Analytics", async () => {
    api.timeseries.mockResolvedValue(trend());
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Sales Analytics" })).toBeInTheDocument();
    expect(screen.getByText(/Turn your sales data into decisions/)).toBeInTheDocument();
  });

  it("shows the date range it actually covers beside a range picker", async () => {
    api.timeseries.mockResolvedValue(trend());
    renderPage();
    expect((await screen.findAllByText("1 Aug 2026 – 26 Oct 2026")).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Sales date range")).toHaveValue("365");
  });

  it("compares sales, items and order value with the period before the range", async () => {
    api.timeseries.mockResolvedValue(trend());
    renderPage();
    const sales = await card("Sales (before returns)");
    expect(sales).toHaveTextContent("₹2,600");
    expect(sales).toHaveTextContent("Up 30.0% vs previous period");
    expect(await card("Items sold")).toHaveTextContent("Up 50.0% vs previous period");
    const order = await card("Average order value");
    expect(order).toHaveTextContent("₹650");
    expect(order).toHaveTextContent("Down 2.5% vs previous period");
  });

  it("compares this month with the same days of last month, not the whole month", async () => {
    api.timeseries.mockResolvedValue(trend());
    renderPage();
    expect(await card("This month")).toHaveTextContent("Up 25.0% vs same days last month");
  });

  it("says there is nothing to compare with when history does not reach back far enough", async () => {
    api.timeseries.mockResolvedValue(trend({ previous_period: null }));
    renderPage();
    expect(await card("Sales (before returns)")).toHaveTextContent("No earlier sales to compare");
    expect(screen.getByRole("group", { name: "Items sold" })).not.toHaveTextContent("vs previous period");
  });

  it("does not compare, or average, amounts across currencies", async () => {
    api.timeseries.mockResolvedValue(trend({ currency: null, currencies: ["INR", "USD"], series: [
      { bucket: "2026-09-01", units_sold: 3, gross_revenue: null, transactions: 2, revenue_by_currency: { INR: 1000, USD: 50 } },
      { bucket: "2026-10-01", units_sold: 3, gross_revenue: null, transactions: 1, revenue_by_currency: { INR: 10 } },
    ] }));
    renderPage();
    const sales = await card("Sales (before returns)");
    expect(sales).toHaveTextContent("₹1,010 · $50");
    expect(sales).toHaveTextContent("Mixed currencies can't be compared");
    expect(await card("Average order value")).toHaveTextContent("Unavailable");
    expect(screen.getByRole("group", { name: "Items sold" })).toHaveTextContent("Up 50.0% vs previous period");
  });

  it("leaves average order value unavailable when the API does not count sales records", async () => {
    api.timeseries.mockResolvedValue(trend({ series: [
      { bucket: "2026-08-01", units_sold: 2, gross_revenue: 1000 },
      { bucket: "2026-09-01", units_sold: 3, gross_revenue: 1500 },
    ] }));
    renderPage();
    expect(await card("Average order value")).toHaveTextContent("Unavailable");
  });

  it("titles the chart by its grouping and expands it into a dialog", async () => {
    api.timeseries.mockResolvedValue(trend());
    renderPage();
    expect(await screen.findByRole("heading", { name: "Sales over time" })).toBeInTheDocument();
    expect(screen.getByText("Monthly sales trend")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Weekly" }));
    expect(await screen.findByText("Weekly sales trend")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand chart" }));
    const dialog = screen.getByRole("dialog", { name: "Sales over time" });
    expect(await within(dialog).findByRole("img", { name: /Sales amount by week/ })).toBeInTheDocument();
  });

  it("shows no forecast controls, because no rupee forecast exists", async () => {
    api.timeseries.mockResolvedValue(trend());
    renderPage();
    await screen.findByRole("heading", { name: "Sales over time" });
    expect(screen.queryByRole("switch", { name: /forecast/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/forecast range/i)).not.toBeInTheDocument();
  });

  it("lists the top locations with their share and opens the rest on request", async () => {
    api.timeseries.mockResolvedValue(trend());
    const place = (name: string, amount: number) => ({ name, gross_revenue: amount, units_sold: amount / 100, currency: "INR", revenue_by_currency: { INR: amount } });
    api.branches.mockResolvedValue({ unassigned_records: 0, branches: [
      place("default", 5000), place("warehouse-a", 3000), place("north", 1000), place("south", 500), place("east", 500),
    ] });
    renderPage();
    const locations = await screen.findByRole("region", { name: "Sales by location" });
    expect(within(locations).getByText("50%")).toBeInTheDocument();
    // South and east tie on sales, so the tie breaks alphabetically and south is the fifth row.
    expect(within(locations).queryByText("south")).not.toBeInTheDocument();
    fireEvent.click(within(locations).getByRole("button", { name: "View all" }));
    expect(within(screen.getByRole("dialog", { name: "All locations" })).getByText("south")).toBeInTheDocument();
  });

  it("offers no View all when every location already fits", async () => {
    api.timeseries.mockResolvedValue(trend());
    api.branches.mockResolvedValue({ unassigned_records: 0, branches: [
      { name: "default", gross_revenue: 5000, units_sold: 50, currency: "INR", revenue_by_currency: { INR: 5000 } },
    ] });
    renderPage();
    const locations = await screen.findByRole("region", { name: "Sales by location" });
    expect(within(locations).queryByRole("button", { name: "View all" })).not.toBeInTheDocument();
  });

  it("ranks the best-selling products by number", async () => {
    api.timeseries.mockResolvedValue(trend());
    api.topProducts.mockResolvedValue({ industry: "fashion", period: "year", products: [
      { sku_id: "1", sku_code: "SWF-KRT-005", product_name: "Kurta", units_sold: 119, gross_revenue: 118881, currency: "INR", returns: 0 },
      { sku_id: "2", sku_code: "SWF-TOP-019", product_name: "Top", units_sold: 117, gross_revenue: 163683, currency: "INR", returns: 0 },
    ] });
    renderPage();
    const table = await screen.findByRole("table", { name: "Best-selling products" });
    expect(within(table).getByText("1")).toBeInTheDocument();
    expect(within(table).getByText("2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Top selling products" })).toBeInTheDocument();
  });
});

it("asks an admin to confirm before deleting sales", async () => {
  act(() => useAuthStore.setState({ role: "admin" }));
  api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
  api.topProducts.mockResolvedValue({ products: [] });
  api.deleteAll.mockResolvedValue({ deleted: 1 });
  api.branches.mockResolvedValue({ branches: [], unassigned_records: 0 });
  api.timeseries.mockResolvedValue({ currency: "INR", currencies: ["INR"], series: [] });
  reports.mockResolvedValue({ data: { status: "unavailable", report: null } });
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Delete all sales" }));
  expect(api.deleteAll).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete all sales" }));
  await waitFor(() => expect(api.deleteAll).toHaveBeenCalledOnce());
});

it("shows deletion errors inside the confirmation", async () => {
  act(() => useAuthStore.setState({ role: "admin" }));
  api.summary.mockResolvedValue(summary(bucket({}), "INR", ["INR"]));
  api.topProducts.mockResolvedValue({ products: [] });
  api.branches.mockResolvedValue({ branches: [], unassigned_records: 0 });
  api.timeseries.mockResolvedValue({ currency: "INR", currencies: ["INR"], series: [] });
  api.deleteAll.mockRejectedValue({ response: { data: { detail: "Sales could not be matched." } } });
  reports.mockResolvedValue({ data: { status: "unavailable", report: null } });
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Delete all sales" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete all sales" }));
  expect(await within(screen.getByRole("dialog")).findByText("Sales could not be matched.")).toBeInTheDocument();
});
