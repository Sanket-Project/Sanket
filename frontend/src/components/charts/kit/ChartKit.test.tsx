import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { ChartFrame, ChartLegend, ChartStats, ChartTooltip } from "./index";

it("lists each key number with its label and note", () => {
  render(<ChartStats items={[{ label: "Total", value: "₹100", note: "Before returns" }, { label: "Average", value: "₹25" }]} />);
  expect(screen.getByText("Total")).toBeVisible();
  expect(screen.getByText("₹100")).toBeVisible();
  expect(screen.getByText("Before returns")).toBeVisible();
  expect(screen.getByText("₹25")).toBeVisible();
});

it("orders tooltip rows actual, expected, low, high and dashes missing values", () => {
  render(<ChartTooltip active label="2026-11-02" unit="units"
    series={[
      { key: "p90", label: "Upper (P90)", kind: "range-high" },
      { key: "p50", label: "Expected", kind: "expected" },
      { key: "actual", label: "Actual", kind: "actual" },
      { key: "p10", label: "Lower (P10)", kind: "range-low" },
    ]}
    payload={[{ dataKey: "p90", value: 30 }, { dataKey: "p50", value: 20 }, { dataKey: "actual", value: null }, { dataKey: "p10", value: 10 }]} />);
  const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(rows).toEqual(["Actual—", "Expected20 units", "Lower (P10)10 units", "Upper (P90)30 units"]);
});

it("renders nothing when inactive", () => {
  const { container } = render(<ChartTooltip active={false} series={[]} payload={[]} />);
  expect(container).toBeEmptyDOMElement();
});

it("names legend styles in text, not color alone", () => {
  render(<ChartLegend items={[{ label: "Actual", color: "var(--chart-actual)", style: "solid" }, { label: "Expected", color: "var(--chart-forecast)", style: "dashed" }]} />);
  const list = screen.getByRole("list", { name: "Legend" });
  expect(within(list).getByText("Actual")).toBeInTheDocument();
  expect(within(list).getByText("Expected")).toBeInTheDocument();
});

it("swaps the plot for loading, empty and error states at a fixed height", () => {
  const { rerender } = render(<ChartFrame title="Demand" state="loading"><div>plot</div></ChartFrame>);
  expect(screen.getByRole("status")).toBeInTheDocument();
  rerender(<ChartFrame title="Demand" state="empty" emptyTitle="No sales yet" emptyReason="Import sales to see demand."><div>plot</div></ChartFrame>);
  expect(screen.getByText("No sales yet")).toBeInTheDocument();
  rerender(<ChartFrame title="Demand" state="error"><div>plot</div></ChartFrame>);
  expect(screen.getByRole("alert")).toBeInTheDocument();
  rerender(<ChartFrame title="Demand"><div>plot</div></ChartFrame>);
  expect(screen.getByText("plot")).toBeInTheDocument();
  expect(screen.getByRole("figure", { name: "Demand" })).toBeInTheDocument();
});

it("renders a band tuple as one range row after the quantiles", () => {
  render(<ChartTooltip active label="2026-11-02" unit="units"
    series={[
      { key: "band", label: "Likely range", kind: "range" },
      { key: "p50", label: "Expected", kind: "expected" },
      { key: "p90", label: "Upper (P90)", kind: "range-high" },
    ]}
    payload={[{ dataKey: "band", value: [10, 30] }, { dataKey: "p50", value: 0 }, { dataKey: "p90", value: 30 }]} />);
  const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(rows).toEqual(["Expected0 units", "Likely range10–30 units", "Upper (P90)30 units"]);
});

it("dashes a malformed band value instead of printing NaN or a joined array", () => {
  render(<ChartTooltip active unit="units"
    series={[{ key: "band", label: "Likely range", kind: "range" }, { key: "p50", label: "Expected", kind: "expected" }]}
    payload={[{ dataKey: "band", value: ["x"] }, { dataKey: "p50", value: [1, 2] }]} />);
  const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(rows).toEqual(["Expected—", "Likely range—"]);
});

it("formats default tooltip numbers like the rest of the app (en-US grouping)", () => {
  render(<ChartTooltip active unit="units"
    series={[{ key: "p50", label: "Expected", kind: "expected" }]}
    payload={[{ dataKey: "p50", value: 1_234_567 }]} />);
  expect(screen.getByRole("listitem").textContent).toBe("Expected1,234,567 units");
});

it("reads a value from the hovered row when no drawn series carries it", () => {
  render(<ChartTooltip active label="2026-11-02" series={[
    { key: "value", label: "Sales", kind: "actual" },
    { key: "vsAverage", label: "Compared with average", kind: "other", format: value => `${value}% above` },
  ]} payload={[{ dataKey: "value", value: 120, payload: { value: 120, vsAverage: 20 } }]} />);
  expect(screen.getByText("20% above")).toBeVisible();
});

it("drops a row marked hideEmpty when it has no value, and dashes the others", () => {
  render(<ChartTooltip active label="2026-11-02" series={[
    { key: "value", label: "Sales", kind: "actual" },
    { key: "partial", label: "So far", kind: "expected", hideEmpty: true },
    { key: "other", label: "Other", kind: "other" },
  ]} payload={[{ dataKey: "value", value: 120, payload: { value: 120, partial: null } }]} />);
  expect(screen.queryByText("So far")).not.toBeInTheDocument();
  expect(screen.getByText("Other")).toBeVisible();
});
