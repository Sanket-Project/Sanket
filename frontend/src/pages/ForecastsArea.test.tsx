import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

vi.mock("./Forecasts", () => ({ ForecastsPage: () => <p>standard body</p> }));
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
