import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ latest: vi.fn(), create: vi.fn(), get: vi.fn() }));
vi.mock("@/api/hybridForecast", () => ({ hybridForecastApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/hooks/useWebSocket", () => ({ useWebSocket: () => ({ subscribe: () => () => {} }) }));
vi.mock("@/components/forecast-board/ForecastBoard", () => ({
  ForecastBoard: ({ source }: { source: string }) => <div>Board for {source}</div>,
}));
import { HybridForecastsPage } from "./HybridForecasts";

const summary = {
  industry: "fashion", horizon_weeks: 12, generated_at: "2026-11-02T12:00:00Z", validation_status: "unvalidated_scenario",
  trend: { industry: "fashion", score: 0.2, volatility: 0.1, sample_count: 12, by_kind: {}, drivers: [], horizon_days: 84, as_of: "2026-11-02T12:00:00Z" },
  explanation: { median_shift_pct: 0.04, band_change_pct: 0.1, baseline_band_mean: 1, adjusted_band_mean: 1.1, drivers: [] },
  scenarios: { base: { name: "base", label: "Base", horizon_total: 1200, weekly_path: [], narrative: "Steady", drivers: [] } },
  alerts_generated: 0, data_source: "chronos_zero_shot",
};
const savedRun = { run: { run_id: "h1", horizon_weeks: 12, completed_at: "2026-11-02T12:00:00Z", series_count: 40, result: summary } };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><HybridForecastsPage /></MemoryRouter></QueryClientProvider>);

beforeEach(() => { vi.clearAllMocks(); api.latest.mockResolvedValue({ run: null }); });

it("labels hybrid output as scenario-only and disables operational alerts", async () => {
  renderPage();
  expect(screen.getByText(/Scenario only/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /Generate shortage alerts/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Run scenario" })).toBeInTheDocument();
  expect(await screen.findByText("No hybrid projections yet")).toBeInTheDocument();
});

it("groups run controls in a labelled filter bar", () => {
  renderPage();
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  expect(within(controls).getByRole("spinbutton", { name: "Forecast horizon (weeks)" })).toHaveValue(12);
});

it("loads the saved run on open, so a result survives a reload", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  expect(await screen.findByText("Board for hybrid")).toBeInTheDocument();
  expect(screen.getByText(/Trend signals moved every SKU by the same \+4.0%/)).toBeInTheDocument();
  expect(screen.getByText("Unvalidated scenario")).toBeInTheDocument();
  expect(screen.getByText(/40 SKUs/)).toBeInTheDocument();
  expect(screen.queryByText("No hybrid projections yet")).not.toBeInTheDocument();
});

it("says when a saved run was made, because it can be old", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  expect(await screen.findByText(/Run on Nov 2, 2026/)).toBeInTheDocument();
});

it("keeps the detail in a collapsed section", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  const details = (await screen.findByText("How trends changed this forecast")).closest("details") as HTMLDetailsElement;
  expect(details.open).toBe(false);
});

it("shows the new result as soon as a run finishes", async () => {
  api.create.mockResolvedValue({ run_id: "h2", status: "pending" });
  api.get.mockResolvedValue({ run_id: "h2", status: "completed", result: { ...summary, series: [] }, error: null });
  renderPage();
  await screen.findByText("No hybrid projections yet");
  api.latest.mockResolvedValue(savedRun);
  await userEvent.setup().click(screen.getByRole("button", { name: "Run scenario" }));
  expect(await screen.findByText("Board for hybrid")).toBeInTheDocument();
});

it("reports a failed load instead of claiming no run exists", async () => {
  api.latest.mockRejectedValue(new Error("offline"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry scenario" })).toBeInTheDocument();
  expect(screen.queryByText("No hybrid projections yet")).not.toBeInTheDocument();
});
