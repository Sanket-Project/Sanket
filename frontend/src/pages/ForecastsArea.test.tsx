import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("./Forecasts", async () => {
  const { ForecastAreaActions } = await import("@/components/forecast/ForecastAreaActions");
  return { ForecastsPage: () => <><ForecastAreaActions><button type="button">Excel</button></ForecastAreaActions><p>standard body</p></> };
});
vi.mock("./HybridForecasts", () => ({ HybridForecastsPage: () => <p>hybrid body</p> }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { ForecastsArea } from "./ForecastsArea";

it("shows one Forecasts page with the standard tab current", () => {
  render(<MemoryRouter initialEntries={["/workspace/forecasts"]}><ForecastsArea tab="standard" /></MemoryRouter>);
  expect(screen.getByRole("heading", { level: 1, name: "Forecasts" })).toBeInTheDocument();
  const tabs = screen.getByRole("navigation", { name: "Forecast type" });
  expect(within(tabs).getByRole("link", { name: "Standard forecast" })).toHaveAttribute("aria-current", "page");
  expect(within(tabs).getByRole("link", { name: /Hybrid/ })).toHaveAttribute("href", "/workspace/forecasts/hybrid");
  expect(screen.getByText("standard body")).toBeInTheDocument();
});

it("marks the hybrid tab as a scenario", () => {
  render(<MemoryRouter initialEntries={["/workspace/forecasts/hybrid"]}><ForecastsArea tab="hybrid" /></MemoryRouter>);
  const hybrid = within(screen.getByRole("navigation", { name: "Forecast type" })).getByRole("link", { name: /Hybrid/ });
  expect(hybrid).toHaveAttribute("aria-current", "page");
  expect(hybrid).toHaveTextContent("Scenario");
  expect(screen.getByText("hybrid body")).toBeInTheDocument();
});

it("puts the page's export buttons on the tab row, not a row of their own", () => {
  render(<MemoryRouter initialEntries={["/workspace/forecasts"]}><ForecastsArea tab="standard" /></MemoryRouter>);
  const row = screen.getByRole("navigation", { name: "Forecast type" }).parentElement!;
  expect(within(row).getByRole("button", { name: "Excel" })).toBeInTheDocument();
});
