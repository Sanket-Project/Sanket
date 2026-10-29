import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/hooks/useWebSocket", () => ({ useWebSocket: () => ({ subscribe: () => () => {} }) }));
import { HybridForecastsPage } from "./HybridForecasts";
import { SCENARIO_TOOLTIP_SERIES } from "@/components/charts/forecastChartData";

it("labels hybrid output as scenario-only and disables operational alerts", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HybridForecastsPage /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByText(/Scenario only/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /Generate shortage alerts/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Run scenario" })).toBeInTheDocument();
});

it("groups run controls in a labelled filter bar and shows an honest empty state", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HybridForecastsPage /></MemoryRouter></QueryClientProvider>);
  const controls = screen.getByRole("group", { name: "Scenario run controls" });
  expect(within(controls).getByRole("spinbutton", { name: "Forecast horizon (weeks)" })).toHaveValue(12);
  expect(screen.getByRole("button", { name: "Run scenario" })).toBeInTheDocument();
  expect(screen.getByText("No hybrid projections yet")).toBeInTheDocument();
});

it("scenario tooltip orders scenario, baseline, then the range", () => {
  expect(SCENARIO_TOOLTIP_SERIES.map((s) => s.kind)).toEqual(["expected", "other", "range"]);
});
