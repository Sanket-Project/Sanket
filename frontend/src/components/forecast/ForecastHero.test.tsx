import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ForecastHero } from "./ForecastHero";

it("states the forecast as a plain sentence with the units first", () => {
  render(<ForecastHero sourceLabel="Chronos zero-shot" state="ready" units={14199.6} weeks={12}
    lede="8% more than the last 12 recorded weeks." facts={[{ label: "Busiest week", value: "1,640 units", note: "w/c 22 Dec" }]} />);
  expect(screen.getByRole("heading", { level: 3, name: "About 14,200 units will sell in the next 12 weeks" })).toBeInTheDocument();
  expect(screen.getByText("Chronos zero-shot")).toBeInTheDocument();
  expect(screen.getByText("1,640 units")).toBeInTheDocument();
});

it("words a trend scenario as conditional", () => {
  render(<ForecastHero variant="scenario" sourceLabel="Hybrid trend-adjusted" state="ready" units={1200} weeks={12} facts={[]} />);
  expect(screen.getByRole("heading", { level: 3, name: "About 1,200 units in the next 12 weeks if recent trends hold" })).toBeInTheDocument();
});

for (const state of ["loading", "generating", "failed", "unavailable", "empty"] as const) {
  it(`never shows a number while ${state}`, () => {
    render(<ForecastHero sourceLabel="Source not recorded" state={state} units={999} weeks={12}
      facts={[{ label: "Busiest week", value: "1,640 units" }]} chart={<p>chart</p>} />);
    expect(screen.getByRole("heading", { level: 3 }).textContent).not.toMatch(/\d/);
    expect(screen.queryByText("1,640 units")).not.toBeInTheDocument();
    expect(screen.queryByText("chart")).not.toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
}

it("announces a failure with its reason", () => {
  render(<ForecastHero sourceLabel="Source not recorded" state="failed" stateTitle="The saved forecast could not be loaded"
    stateReason="Open Forecasts to retry. No substitute prediction is shown." facts={[]} />);
  expect(screen.getByRole("heading", { level: 3, name: "The saved forecast could not be loaded" })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Open Forecasts to retry.");
});

it("shows only a dash for each fact outside the ready state, not a note that describes a missing value", () => {
  render(<ForecastHero sourceLabel="Source unavailable" state="failed" stateTitle="The saved forecast could not be loaded"
    facts={[{ label: "How sure we are", value: "2 of 6 SKUs", note: "have a confident forecast" }]} />);
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.queryByText("have a confident forecast")).not.toBeInTheDocument();
});

it("gives a fact's icon a tinted square", () => {
  render(<ForecastHero sourceLabel="Chronos zero-shot" state="ready" units={10} weeks={2}
    facts={[{ label: "Busiest week", value: "6 units", icon: <span data-testid="icon" /> }]} />);
  expect(screen.getByTestId("icon").parentElement).toHaveClass("tone-soft", "tone-icon");
});
