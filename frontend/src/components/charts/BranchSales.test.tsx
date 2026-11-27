import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { BranchSales, type BranchSalesRow } from "./BranchSales";

const rows: BranchSalesRow[] = [
  { name: "North", amount: 75, units: 3, currency: "INR" },
  { name: "South", amount: 25, units: 1, currency: "INR" },
];
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => localStorage.clear());
it("offers saved category views and keeps exact category labels", () => {
  const view = render(<BranchSales rows={rows} period="This month" variant="compact" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "donut" } });
  expect(screen.getByRole("img", { name: /donut chart/i })).toBeInTheDocument();
  expect(screen.getByText("North")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Chart labels" })).toHaveTextContent("North · 75%");
  view.unmount();
  render(<BranchSales rows={rows} period="This month" />);
  expect(screen.getByRole("combobox", { name: "Branch chart type" })).toHaveValue("donut");
});
it("uses bars for negative values without misrepresenting a share", () => {
  localStorage.setItem("sanket.chart.branch-sales", "pie");
  render(<BranchSales rows={[rows[0], { ...rows[1], amount: -5 }]} period="This month" />);
  expect(screen.getByRole("combobox", { name: "Branch chart type" })).toHaveValue("bar");
  expect(screen.queryByRole("option", { name: "Pie" })).not.toBeInTheDocument();
  expect(screen.getByText(/Shares need non-negative values/)).toBeInTheDocument();
});
it("does not create category charts without identified locations", () => {
  render(<BranchSales rows={[{ ...rows[0], name: " " }]} period="This month" />);
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("labels pie shares without requiring hover or a separate color key", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(screen.getByRole("list", { name: "Chart labels" })).toHaveTextContent("North · 75%");
  expect(screen.getByRole("list", { name: "Chart labels" })).toHaveTextContent("South · 25%");
});

it("states the comparison period and explains the largest recorded share", () => {
  render(<BranchSales rows={rows} period="This month" />);
  expect(screen.getByText("North accounts for 75% of sales amount.")).toBeVisible();
});

const many: BranchSalesRow[] = ["A", "B", "C", "D", "E", "F", "G"].map((name, index) => ({ name, amount: 70 - index * 10, units: 7 - index, currency: "INR" }));

it("leads with the top location, total and count", () => {
  render(<BranchSales rows={rows} period="This month" />);
  expect(screen.getByText("Top branch")).toBeVisible();
  expect(screen.getByText("75% of sales amount")).toBeVisible();
  expect(screen.getByText("Total sales amount")).toBeVisible();
  expect(screen.getByText("Branches")).toBeVisible();
});

it("shows each number once in pie view instead of repeating the ranked list", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(screen.queryByText("01")).not.toBeInTheDocument();
});

it("shows the total inside the donut", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "donut" } });
  expect(within(screen.getByRole("img", { name: /donut chart/i })).getByText(/100/)).toBeInTheDocument();
});

it("leaves the donut centre empty in pie view", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(within(screen.getByRole("img", { name: /pie chart/i })).queryByText(/100/)).not.toBeInTheDocument();
});

it("groups small rows as Other and lists them on request", () => {
  render(<BranchSales rows={many} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  const labels = screen.getByRole("list", { name: "Chart labels" });
  expect(labels).toHaveTextContent("Other branches");
  expect(labels).not.toHaveTextContent("G ·");
  fireEvent.click(within(labels).getByRole("button", { name: "Show 2 more" }));
  expect(labels).toHaveTextContent("G ·");
});

it("keeps the exclusion note in pie view", () => {
  render(<BranchSales rows={rows} period="This month" unassigned={3} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "pie" } });
  expect(screen.getByText(/3 records have no branch name/)).toBeVisible();
});

const mixed: BranchSalesRow[] = [
  { name: "North", amount: null, units: 5, currency: null, revenue_by_currency: { INR: 500, USD: 20 } },
  { name: "South", amount: null, units: 2, currency: null, revenue_by_currency: { INR: 100 } },
];

it("keeps each currency's amount on the row when amounts cannot be added", () => {
  render(<BranchSales rows={mixed} period="This month" />);
  expect(screen.getByText(/500.*·.*20/)).toBeInTheDocument();
  expect(screen.getByText("Total items sold")).toBeVisible();
});

it("names no top location when nothing sold", () => {
  render(<BranchSales rows={[{ ...rows[0], amount: 0, units: 0 }, { ...rows[1], amount: 0, units: 0 }]} period="This month" />);
  expect(screen.queryByText("Top branch")).not.toBeInTheDocument();
});

it("says what the donut total measures", () => {
  render(<BranchSales rows={rows} period="This month" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Branch chart type" }), { target: { value: "donut" } });
  expect(within(screen.getByRole("img", { name: /donut chart/i })).getByText("Total sales amount")).toBeInTheDocument();
});

it("describes figures as after returns in net reports", () => {
  render(<BranchSales rows={rows} period="This month" net />);
  expect(screen.getByText("Total sales after returns")).toBeVisible();
  expect(screen.getByText("75% of sales after returns")).toBeVisible();
});
