import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PersistedForecast } from "@/api/forecasts";
import type { ForecastResponse } from "@/types/api";

// jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one to mount.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const api = vi.hoisted(() => ({
  generate: vi.fn(),
  latest: vi.fn(),
  refresh: vi.fn(),
  decisions: vi.fn(),
  skus: vi.fn(),
  locationForecast: vi.fn(),
  average: vi.fn(),
}));
vi.mock("@/api/periodProjection", () => ({ periodProjectionApi: { get: api.average } }));
// Folded sections remember being opened (sanket.disclosure.*), so each test starts from a clean browser.
beforeEach(() => { localStorage.clear(); api.average.mockResolvedValue({ status: "unavailable" }); });

vi.mock("@/api/forecasts", () => ({
  forecastsApi: { generate: api.generate, latest: api.latest, refresh: api.refresh },
  forecastConfidenceApi: { list: vi.fn().mockResolvedValue({ industry: "fashion", run_id: null, scored: 0, skus: [] }) },
}));
vi.mock("@/api/decisions", () => ({ decisionsApi: { list: api.decisions } }));
vi.mock("@/api/skus", () => ({ skusApi: { list: api.skus } }));
vi.mock("@/api/locations", () => ({ locationsApi: { forecast: api.locationForecast } }));
vi.mock("@/api/export", () => ({ exportApi: { forecastXlsx: vi.fn(), signalsCsv: vi.fn() } }));
vi.mock("@/api/salesAnalytics", () => ({ salesAnalyticsApi: { timeseries: vi.fn().mockResolvedValue({ granularity: "week", current_bucket: null, series: [] }) } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/components/forecast-board/ForecastBoard", () => ({
  ForecastBoard: ({ onRefreshForecast }: { onRefreshForecast?: () => void }) =>
    <div>Forecast board<button type="button" onClick={onRefreshForecast}>Refresh from the board</button></div>,
}));

import { ForecastsPage } from "@/pages/Forecasts";
import { ForecastsArea } from "@/pages/ForecastsArea";

const response = (n: number, extra: Partial<PersistedForecast> = {}): PersistedForecast => ({
  run_id: "run-1",
  n_predictions: n * 2,
  source: "chronos_zero_shot",
  context_source: "database",
  n_series: n,
  calendar: "W-MON-UTC",
  history_end: "2026-10-26",
  first_forecast_week: "2026-10-26",
  omitted: [],
  completed_at: "2026-10-26T00:00:00Z", age_seconds: 7200, horizon_weeks: 12,
  total_skus: n, offset: 0, limit: 6, has_more: n > 6, omitted_count: extra.omitted?.length ?? 0,
  location_status: "ready",
  sku_labels: Object.fromEntries(skuList(8).map((sku) => [sku.id, { code: sku.sku_code, name: sku.description }])),
  rows: Array.from({ length: n }, (_, i) =>
    ["2026-10-26", "2026-11-02"].map((d) => ({
      sku_id: `sku-${i + 1}`, forecast_date: d, p10: 5, p50: 10, p90: 15,
    })),
  ).flat(),
  ...extra,
});

const skuList = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `sku-${i + 1}`, sku_code: `KURTI-${i + 1}`, description: `Kurti ${i + 1}` }));

const setForecast = (forecast: ForecastResponse) => api.latest.mockImplementation(({ offset = 0, search = "" }) => {
  const allIds = [...new Set(forecast.rows.map((r) => r.sku_id))].filter((id) => {
    const label = (forecast as PersistedForecast).sku_labels?.[id];
    return !search || label?.code.includes(search) || label?.name.includes(search);
  });
  const ids = allIds.slice(offset, offset + 6);
  return Promise.resolve({ forecast: { ...forecast, offset, rows: forecast.rows.filter((r) => ids.includes(r.sku_id)) }, refresh: null, stale: false });
});

it("identifies stale saved results while a refresh is running", async () => {
  api.latest.mockResolvedValue({ forecast: response(1), stale: true,
    refresh: { id: "refresh", status: "running", industry: "fashion" } });
  api.skus.mockResolvedValue(skuList(1));
  renderPage();
  expect(await screen.findByText(/Saved forecast is out of date/)).toBeInTheDocument();
});

it("warns that a failed refresh leaves the saved result unverified against latest data", async () => {
  api.latest.mockResolvedValue({ forecast: response(1), stale: true,
    refresh: { id: "refresh", status: "failed", industry: "fashion", error: "Worker unavailable" } });
  api.skus.mockResolvedValue(skuList(1));
  renderPage();
  expect(await screen.findByText(/Refresh failed; showing the saved forecast/)).toHaveTextContent("may not include your latest data");
});

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <ForecastsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const openFold = (title: string) => {
  const details = screen.getByText(title).closest("details") as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return details;
};

const axiosError = (status: number, detail: string) =>
  Object.assign(new Error(detail), { isAxiosError: true, response: { status, data: { detail } } });

it("defaults to an available average-sales projection without starting Chronos", async () => {
  api.latest.mockClear(); api.refresh.mockClear();
  api.average.mockResolvedValue({ status: "available", catalogue_skus: 100, eligible_skus: 10,
    missing_skus: 89, unsupported_skus: 1, filtered_skus: 0, projected_units: 0,
    projection_start: "2026-10-27", projection_end: "2027-01-18", source_periods: [], limitations: [], rows: [] });
  renderPage();
  expect(await screen.findByRole("heading", { name: "Average-sales projection" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Chronos model" })).toBeInTheDocument();
  expect(api.latest).not.toHaveBeenCalled();
  expect(api.refresh).not.toHaveBeenCalled();
});

describe("Forecasts page (audit F04, F08)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.refresh.mockResolvedValue({ refresh: { id: "job", status: "pending", industry: "fashion", horizon_weeks: 12 }, stale: true });
    api.decisions.mockResolvedValue({ decisions: [] });
    api.skus.mockResolvedValue(skuList(8));
  });

  it("shows the model actually used, without invented claims", async () => {
    setForecast(response(6));
    renderPage();

    expect(await screen.findByText("Forecast board")).toBeInTheDocument();
    expect(screen.getAllByText(/Chronos zero-shot/).length).toBeGreaterThan(0);
    expect(screen.getByText(/no external signals are applied/i)).toBeInTheDocument();
    // WCAG 1.4.1: the inline link must not be distinguished by colour alone.
    expect(screen.getByRole("link", { name: "Hybrid tab" })).toHaveClass("underline");
    expect(screen.getByText(/has not been shown to beat simple baselines on every SKU/)).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/\bTFT\b|DeepAR|Prophet|Live ensemble|12% above|sell-through projected/);
    expect(text).not.toMatch(/Buy now|No purchase needed|Maintain current levels|no urgent action needed|stockout risk is elevated|Place purchase orders/i);
  });
  it("lists SKUs that were not forecast and why", async () => {
    setForecast(
      response(2, { omitted: [{ sku_id: "sku-7", reason: "no_sales_history", observations: 0 }] }),
    );
    renderPage();

    expect(await screen.findByText("SKUs not forecast (1)")).toBeInTheDocument();
    expect(screen.getByText("KURTI-7")).toBeInTheDocument();
    expect(screen.getByText(/never sold/i)).toBeInTheDocument();
  });
  it("explains a refusal from the service instead of showing a blank page", async () => {
    api.latest.mockRejectedValue(axiosError(422, "Cannot zero-shot forecast: no SKU has the 8 weekly observations"));
    renderPage();

    expect(await screen.findByText(/no SKU has the 8 weekly observations/)).toBeInTheDocument();
  });

  it("never substitutes a decision-derived plan when the service is down", async () => {
    api.latest.mockRejectedValue(axiosError(503, "Forecast service unavailable"));
    api.decisions.mockResolvedValue({ decisions: [
      { sku_id: "sku-1", inputs: { demand_p50_over_window: 70, protection_days: 49 } },
    ] });
    renderPage();

    expect(await screen.findByText(/Forecast service unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/not a model forecast/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Forecast board")).not.toBeInTheDocument();
  });
});


it("shows persisted age and actual horizon while a different horizon refreshes", async () => {
  setForecast(response(2, { horizon_weeks: 2 }));
  api.refresh.mockRejectedValue(axiosError(503, "Queue unavailable"));
  renderPage();
  expect(await screen.findByText(/Generated 2 hours ago/)).toBeInTheDocument();
  expect(screen.getByText(/^2 weeks · saved /)).toBeInTheDocument();
  const user = userEvent.setup();
  openFold("Forecast settings");
  await user.click(screen.getByRole("button", { name: /Refresh forecast/i }));
  expect(await screen.findByText(/Queue unavailable/)).toBeInTheDocument();
  expect(screen.getByText("Forecast board")).toBeInTheDocument();
  expect(api.generate).not.toHaveBeenCalled();
});
it("lets the board refresh the forecast from this page", async () => {
  setForecast(response(2));
  api.refresh.mockReset();
  api.refresh.mockResolvedValue({ refresh: { id: "job", status: "pending", industry: "fashion", horizon_weeks: 12 }, stale: true });
  renderPage();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Refresh from the board" }));
  expect(api.refresh).toHaveBeenCalledTimes(1);
  expect(api.refresh).toHaveBeenCalledWith({ horizon: 12, force: true, force_zero_shot: false });
});

it("shows the board instead of the old SKU grid", async () => {
  setForecast(response(2));
  renderPage();
  expect(await screen.findByText("Forecast board")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Expected demand by SKU" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "By location" })).not.toBeInTheDocument();
});

it("shows generation status for an empty workspace only after queue acceptance", async () => {
  api.latest.mockResolvedValue({ forecast: null, stale: true, refresh: { id: "job", status: "pending" } });
  renderPage();
  expect(await screen.findByText(/Your first forecast is queued/)).toBeInTheDocument();
  expect(api.generate).not.toHaveBeenCalled();
});

it("explains when this industry is waiting behind another tenant forecast", async () => {
  api.latest.mockResolvedValue({ forecast: null, stale: true,
    refresh: { id: "electronics-job", industry: "electronics", status: "running" } });
  renderPage();
  expect(await screen.findByText(/Waiting for another forecast to finish/)).toBeInTheDocument();
  expect(screen.queryByText(/Generating your first forecast/)).not.toBeInTheDocument();
});

it("offers the forecast method as a single choice", async () => {
  api.average.mockResolvedValue({ status: "available", rows: [], limitations: [], source_periods: [] });
  renderPage();
  const group = await screen.findByRole("radiogroup", { name: "Forecast method" });
  expect(within(group).getByRole("radio", { name: "Average-sales projection" })).toHaveAttribute("aria-checked", "true");
});

it("shows unrecorded coverage as unavailable, not as a value", async () => {
  setForecast(response(2, { omitted_count: null as unknown as number }));
  renderPage();
  const answer = await screen.findByRole("region", { name: "The answer" });
  expect(await within(answer).findByText(/2 SKUs forecast, coverage not recorded/)).toBeInTheDocument();
  expect(screen.queryByText("Unknown")).not.toBeInTheDocument();
  expect(within(answer).queryByText(/\b0 not\b/)).not.toBeInTheDocument();
});
it("explains the model, the history used and the range in a folded section", async () => {
  setForecast(response(1));
  renderPage();
  await screen.findByText("Forecast board");
  const fold = openFold("How to read the range");
  expect(fold.open).toBe(true);
  expect(within(fold).getByText(/History used: complete weeks before 2026-10-26/)).toBeInTheDocument();
  expect(within(fold).getByText("P50 — Expected")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Run details" })).not.toBeInTheDocument();
});
it("chooses the horizon from a single-choice control that marks the recommendation", async () => {
  setForecast(response(1));
  renderPage();
  await screen.findByText("Forecast board");
  const settings = openFold("Forecast settings");
  const group = within(settings).getByRole("radiogroup", { name: "Forecast horizon" });
  expect(within(group).getByRole("radio", { name: "12w · recommended" })).toHaveAttribute("aria-checked", "true");
});
it("lists omitted SKUs in a table inside their folded section", async () => {
  setForecast(response(1, { omitted: [{ sku_id: "sku-7", reason: "no_sales_history", observations: 0 }] }));
  renderPage();
  const table = await screen.findByRole("table", { name: "SKUs not forecast" });
  expect(table.closest("details")).not.toBeNull();
});
it("keeps the page heading when forecast methods cannot be loaded", async () => {
  api.average.mockRejectedValue(new Error("offline"));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/workspace/forecasts"]}><ForecastsArea tab="standard" /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("button", { name: "Retry methods" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Forecasts" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open Chronos model" })).toBeInTheDocument();
});

it("answers first: a headline forecast, then each product, then folded settings", async () => {
  setForecast(response(2));
  renderPage();
  const answer = await screen.findByRole("region", { name: "The answer" });
  expect(await within(answer).findByRole("heading", { level: 3 })).toHaveTextContent(/^About .* units will sell in the next \d+ weeks?$/);
  expect(screen.getByRole("region", { name: "Product by product" })).toBeInTheDocument();
  const settings = screen.getByRole("region", { name: "Settings and fine print" });
  for (const title of ["Forecast settings", "How to read the range"]) {
    expect((within(settings).getByText(title).closest("details") as HTMLDetailsElement).open).toBe(false);
  }
  expect(within(answer).getByRole("button", { name: "Plan my next order" })).toBeInTheDocument();
});
it("says 1 week, not 1 weeks, for a one-week run", async () => {
  setForecast(response(1, { horizon_weeks: 1 }));
  renderPage();
  expect(await screen.findByText(/^1 week · saved /)).toBeInTheDocument();
  expect(screen.queryByText(/\b1 weeks\b/)).not.toBeInTheDocument();
});
it("says when sales data ends weeks before the forecast starts", async () => {
  // SANKET Dev Tenant, 2026-12-01: sales end 27 Oct; the forecast starts this week.
  setForecast(response(1, { history_end: "2026-10-26", first_forecast_week: "2026-11-30", bridged_weeks: 5 }));
  renderPage();
  const answer = await screen.findByRole("region", { name: "The answer" });
  expect(await within(answer).findByText(
    /Your sales data has complete weeks up to Oct 25, 2026\. The forecast starts the week of Nov 30, 2026, so it also covers the 5 weeks in between\. Upload newer sales to make it sharper\./,
  )).toBeInTheDocument();
});
it("says nothing about a gap when sales reach last week", async () => {
  setForecast(response(1));
  renderPage();
  await screen.findByText("Forecast board");
  expect(screen.queryByText(/weeks in between/)).not.toBeInTheDocument();
});
