import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { ChartTooltip } from "@/components/charts/kit";
import { FORECAST_TOOLTIP_SERIES, chartSummary, forecastInsights, prepareHistory } from "@/components/charts/forecastChartData";
import type { ForecastRow } from "@/types/api";

// jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one to mount.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const row = (date: string, p50: number): ForecastRow => ({
  sku_id: "portfolio", forecast_date: date, p10: p50 * 0.8, p50, p90: p50 * 1.2,
});

describe("prepareHistory (deep audit F5)", () => {
  it("keeps an observed zero-sales week instead of dropping it", () => {
    const points = prepareHistory([
      { date: "2026-09-28", actual: 3 },
      { date: "2026-10-05", actual: 0 },
      { date: "2026-10-12", actual: 4 },
    ]);
    expect(points.map((p) => p.actual)).toEqual([3, 0, 4]);
  });

  it("keeps a no-records week as a gap, distinct from zero", () => {
    const points = prepareHistory([
      { date: "2026-09-28", actual: null },
      { date: "2026-10-05", actual: 0 },
    ]);
    expect(points[0].actual).toBeNull();
    expect(points[1].actual).toBe(0);
  });

  it("excludes negative (net-of-returns) values rather than plotting them as demand", () => {
    expect(prepareHistory([{ date: "2026-10-05", actual: -2 }])).toEqual([]);
  });
});

describe("chartSummary (deep audit F16)", () => {
  it("reports the true lowest and highest expected values, not the endpoints", () => {
    const summary = chartSummary(
      [row("2026-10-26", 5), row("2026-11-02", 40), row("2026-11-09", 2)],
      [],
    );
    expect(summary).toMatch(/lowest 2/);
    expect(summary).toMatch(/highest 40/);
    expect(summary).not.toMatch(/ranging from 5 to 2/);
  });

  it("states how many history weeks were zero and how many have no records", () => {
    const summary = chartSummary([row("2026-10-26", 5)], [
      { date: "2026-10-05", actual: 0 },
      { date: "2026-10-12", actual: null },
      { date: "2026-10-19", actual: 6 },
    ]);
    expect(summary).toMatch(/1 week with zero sales/);
    expect(summary).toMatch(/1 week with no records/);
  });
});

describe("forecastInsights", () => {
  const history = [10, 20, 30, 40, 50].map((actual, index) => ({ date: `2026-09-${String(index + 1).padStart(2, "0")}`, actual }));
  it("is null without forecast rows", () => expect(forecastInsights([], history)).toBeNull());
  it("names the first forecast week and compares it with the last four recorded weeks", () => {
    const insights = forecastInsights([row("2026-11-02", 42), row("2026-10-26", 70)], history)!;
    expect(insights.first.forecast_date).toBe("2026-10-26");
    expect(insights.recentAverage).toBe(35);
    expect(insights.expectedTotal).toBe(112);
    expect(insights.headline).toBe("In the week of 26 Oct, we expect about 70 units, 100% more than the recent weekly average.");
  });
  it("ignores gaps in the recent average but counts zeros", () => {
    expect(forecastInsights([row("2026-10-26", 10)], [{ date: "2026-10-05", actual: null }, { date: "2026-10-12", actual: 0 }, { date: "2026-10-19", actual: 10 }])!.recentAverage).toBe(5);
  });
  it("compares only with weeks before the forecast starts", () => {
    expect(forecastInsights([row("2026-10-26", 10)], [{ date: "2026-10-19", actual: 4 }, { date: "2026-10-26", actual: 100 }])!.recentAverage).toBe(4);
  });
  it("makes no comparison without history", () => {
    const insights = forecastInsights([row("2026-10-26", 10)], [])!;
    expect(insights.recentAverage).toBeNull();
    expect(insights.headline).toBe("In the week of 26 Oct, we expect about 10 units.");
  });
  it("says when the estimate matches the recent average", () => {
    expect(forecastInsights([row("2026-10-26", 10)], [{ date: "2026-10-19", actual: 10 }])!.headline).toBe("In the week of 26 Oct, we expect about 10 units, about the same as the recent weekly average.");
  });
});

describe("ForecastChart", () => {
  it("leads with a headline and key numbers", () => {
    render(<ForecastChart rows={[row("2026-10-26", 10), row("2026-11-02", 30)]} history={[{ date: "2026-10-19", actual: 5 }]} />);
    expect(screen.getByText(/In the week of 26 Oct, we expect about 10 units/)).toBeVisible();
    expect(screen.getByText("Recent weekly average")).toBeVisible();
    expect(screen.getByText("Expected that week")).toBeVisible();
    expect(screen.getByText("Expected total")).toBeVisible();
    expect(screen.getByText("40 units")).toBeVisible();
    expect(screen.getByText("Likely range that week")).toBeVisible();
    expect(screen.getByText("8–12 units")).toBeVisible();
  });
  it("leaves out the recent average when there is no history", () => {
    render(<ForecastChart rows={[row("2026-10-26", 10)]} />);
    expect(screen.queryByText("Recent weekly average")).not.toBeInTheDocument();
  });
  it("keeps the headline but drops the key numbers when compact", () => {
    render(<ForecastChart rows={[row("2026-10-26", 10)]} compact />);
    expect(screen.getByText(/we expect about 10 units/)).toBeVisible();
    expect(screen.queryByText("Expected total")).not.toBeInTheDocument();
  });
  it("explains the range in plain words beside the chart", () => {
    render(<ForecastChart rows={[row("2026-10-26", 10)]} />);
    expect(screen.getByText(/Real sales can still land outside it/)).toBeVisible();
  });
  it("uses the supplied aggregate-range explanation without claiming individual interval coverage", () => {
    render(<ForecastChart rows={[row("2026-10-26", 10)]} rangeDescription="These bounds add individual estimates; they are not a calibrated range for total demand." />);
    fireEvent.click(screen.getByText("What does the shaded range mean?"));
    expect(screen.getByText(/These bounds add individual estimates/)).toBeVisible();
    expect(screen.queryByText(/nominally an 80%/)).not.toBeInTheDocument();
  });
  it("explains past and future and exposes dated values without a tooltip", () => {
    render(<ForecastChart rows={[row("2026-10-26", 10)]} history={[{ date: "2026-10-05", actual: null }, { date: "2026-10-12", actual: 0 }, { date: "2026-10-19", actual: 7 }]} />);
    expect(screen.getByText("Past sales", { selector: "span" })).toBeVisible();
    expect(screen.getByText("Future estimates")).toBeVisible();
    expect(screen.getByText(/Estimates start 26 Oct 2026/)).toBeVisible();
    fireEvent.click(screen.getByText("See weekly values"));
    const table = screen.getByRole("table", { name: "Weekly sales and estimates" });
    expect(table).toHaveTextContent("No records");
    expect(table).toHaveTextContent("12 Oct 2026");
    expect(table).toHaveTextContent("8–12");
  });
  it("offers trend views, remembers the choice, and retains interval context", () => {
    localStorage.clear();
    const view = render(<ForecastChart rows={[row("2026-10-26", 5)]} />);
    const select = screen.getByRole("combobox", { name: "Forecast chart type" });
    fireEvent.change(select, { target: { value: "bar" } });
    expect(select).toHaveValue("bar");
    expect(screen.getByText("Model estimate range")).toBeInTheDocument();
    view.unmount();
    render(<ForecastChart rows={[row("2026-10-26", 5)]} compact />);
    expect(screen.getByRole("combobox", { name: "Forecast chart type" })).toHaveValue("bar");
  });
  it("states the interval level and unverified coverage", () => {
    render(<ForecastChart rows={[row("2026-10-26", 5)]} unitLabel="units / week" />);
    expect(screen.getByText("Model estimate range")).toBeInTheDocument();
    expect(screen.getByText(/coverage has not been validated/)).toBeInTheDocument();
  });
  it("names the unit of measure when one is given", () => {
    render(<ForecastChart rows={[row("2026-10-26", 5)]} unitLabel="units / week" />);
    expect(screen.getByText("units / week")).toBeInTheDocument();
  });
});

it("tooltip lists actual, expected, then the model interval as one range", () => {
  render(<ChartTooltip active label="2026-10-26" series={FORECAST_TOOLTIP_SERIES}
    payload={[{ dataKey: "band", value: [5, 15] }, { dataKey: "p50", value: 10 }, { dataKey: "actual", value: 9 }]} />);
  const items = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(items).toEqual(["Actual9", "Expected10", "80% model interval5–15"]);
});
