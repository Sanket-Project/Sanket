import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ latest: vi.fn(), create: vi.fn(), get: vi.fn(), scopes: vi.fn() }));
vi.mock("@/api/hybridForecast", () => ({ hybridForecastApi: api }));
vi.mock("@/api/industry", () => ({ industryApi: { profile: vi.fn().mockResolvedValue({ effective_horizon: 26 }) } }));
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

beforeEach(() => {
  vi.clearAllMocks();
  api.latest.mockResolvedValue({ run: null });
  api.scopes.mockResolvedValue({
    categories: [{ name: "Kurtas", sku_count: 5 }],
    styles: [{ id: "p1", name: "Anarkali", category: "Kurtas", sku_count: 3 }],
  });
});

it("labels hybrid output as scenario-only and disables operational alerts", async () => {
  renderPage();
  expect(screen.getByText(/Scenario only/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /Generate shortage alerts/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Run scenario" })).toBeInTheDocument();
  expect(await screen.findByText("No hybrid projections yet")).toBeInTheDocument();
});

it("groups run controls in a labelled filter bar", async () => {
  renderPage();
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  await waitFor(() => expect(within(controls).getByRole("spinbutton", { name: "Forecast horizon (weeks)" })).toHaveValue(26));
});

it("loads the saved run on open, so a result survives a reload", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  expect(await screen.findByText("Board for hybrid")).toBeInTheDocument();
  expect(screen.getByText(/Trends move the baseline by \+4.0%/)).toBeInTheDocument();
  expect(screen.getByText("Scenario · not validated")).toBeInTheDocument();
  expect(screen.getByText(/40 SKUs/)).toBeInTheDocument();
  expect(screen.queryByText("No hybrid projections yet")).not.toBeInTheDocument();
});

it("says when a saved run was made, because it can be old", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  expect(await screen.findByText(/run on Nov 2, 2026/)).toBeInTheDocument();
});

it("explains what the trends changed in the open, and folds the reading guide", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  expect(await screen.findByRole("region", { name: "What the trends changed and why" })).toBeInTheDocument();
  const guide = screen.getByText("How to read these forecasts").closest("details") as HTMLDetailsElement;
  expect(guide.open).toBe(false);
});

it("answers first with the scenario total, and keeps the scenario warning visible", async () => {
  api.latest.mockResolvedValue(savedRun);
  renderPage();
  const answer = await screen.findByRole("region", { name: "The answer" });
  expect(await within(answer).findByRole("heading", { level: 3 })).toHaveTextContent(/^About .* units in the next \d+ weeks? if recent trends hold$/);
  expect(within(answer).getByText("Scenario · not validated")).toBeInTheDocument();
  expect(within(answer).getByText(/Not validated to improve accuracy; no shortage alerts are raised\./)).toBeVisible();
  expect(screen.getByRole("region", { name: "What the trends changed and why" })).toBeInTheDocument();
});

it("starts a run when quick actions asks for one", async () => {
  api.create.mockResolvedValue({ run_id: "h3", status: "pending" });
  api.get.mockResolvedValue({ run_id: "h3", status: "pending", result: null, error: null });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[{ pathname: "/workspace/forecasts/hybrid", state: { autoRun: true } }]}><HybridForecastsPage /></MemoryRouter>
  </QueryClientProvider>);
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(api.create).toHaveBeenCalledWith({ horizon_weeks: 26, include_alerts: false });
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
  // Said once, in the headline; the retry sits under it without repeating the message.
  expect(screen.getAllByText("The saved scenario could not be loaded")).toHaveLength(1);
});

it("says 1 week, not 1 weeks, for a one-week scenario", async () => {
  api.latest.mockResolvedValue({ run: { ...savedRun.run, horizon_weeks: 1 } });
  renderPage();
  expect(await screen.findByText(/^1 week · run on /)).toBeInTheDocument();
  expect(screen.queryByText(/\b1 weeks\b/)).not.toBeInTheDocument();
});

it("runs a scenario for one category or style", async () => {
  api.create.mockResolvedValue({ run_id: "r2", status: "pending" });
  api.get.mockResolvedValue({ run_id: "r2", status: "pending", result: null, error: null });
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByText("Scenario setup"));
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  await within(controls).findByRole("option", { name: "Kurtas (5)" });
  await user.selectOptions(within(controls).getByLabelText("Category"), "Kurtas");
  await user.selectOptions(within(controls).getByLabelText("Style"), "p1");
  await user.click(screen.getByRole("button", { name: "Run scenario" }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith({ horizon_weeks: 26, include_alerts: false, category: "Kurtas", product_ids: ["p1"] }));
});

it("names the scope of the saved scenario", async () => {
  api.latest.mockResolvedValue({ run: { ...savedRun.run, scope: "Kurtas · 5 SKUs" } });
  renderPage();
  expect(await screen.findByText(/Kurtas · 5 SKUs/)).toBeInTheDocument();
});

it("still runs for all products when scopes fail to load", async () => {
  api.scopes.mockRejectedValue(new Error("offline"));
  api.create.mockResolvedValue({ run_id: "r3", status: "pending" });
  api.get.mockResolvedValue({ run_id: "r3", status: "pending", result: null, error: null });
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByText("Scenario setup"));
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  expect(await within(controls).findByRole("option", { name: "Couldn't load categories" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Run scenario" }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith({ horizon_weeks: 26, include_alerts: false }));
});
