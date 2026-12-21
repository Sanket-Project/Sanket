import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { BranchRow } from "@/api/salesAnalytics";

const api = vi.hoisted(() => ({ branchSkus: vi.fn() }));
vi.mock("@/api/salesAnalytics", () => ({ salesAnalyticsApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { WarehouseSalesTable } from "./WarehouseSalesTable";
import { WarehouseSelector } from "./WarehouseSelector";

const row = (code: string, name: string, units: number, over: Partial<BranchRow> = {}): BranchRow => ({
  code, name, units_sold: units, gross_revenue: units * 300, currency: "INR", revenue_by_currency: { INR: units * 300 },
  share: 50, change_pct: 8, ...over,
});
const rows = [row("delhi", "Delhi", 2140), row("pune", "Pune", 1230, { change_pct: -4 }), row("chennai", "Chennai", 610, { change_pct: null })];
const renderTable = (unassigned = 0, noun: "warehouse" | "store" = "warehouse") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <WarehouseSalesTable rows={rows} lookbackDays={90} period="1 Aug – 2 Nov 2026" unassigned={unassigned} noun={noun} />
  </QueryClientProvider>,
);

beforeEach(() => { api.branchSkus.mockReset(); });

it("offers every warehouse plus all of them", () => {
  const onChange = vi.fn();
  render(<WarehouseSelector rows={rows} value="" onChange={onChange} noun="warehouse" />);
  const group = screen.getByRole("radiogroup", { name: "Show sales for" });
  expect(within(group).getByRole("radio", { name: "All warehouses" })).toHaveAttribute("aria-checked", "true");
  fireEvent.click(within(group).getByRole("radio", { name: "Pune" }));
  expect(onChange).toHaveBeenCalledWith("pune");
});

it("switches to a dropdown when there are many warehouses", () => {
  const many = Array.from({ length: 6 }, (_, i) => row(`w${i}`, `Place ${i}`, 10));
  render(<WarehouseSelector rows={many} value="" onChange={() => {}} noun="store" />);
  expect(screen.getByRole("combobox", { name: "Show sales for" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "All stores" })).toBeInTheDocument();
});

it("compares warehouses and shows an unknown change honestly", () => {
  renderTable();
  const table = screen.getByRole("table", { name: "Sales by warehouse" });
  expect(within(table).getByRole("row", { name: /Delhi 2,140 .*50% \+8%/ })).toBeInTheDocument();
  expect(within(table).getByRole("row", { name: /Pune 1,230 .*50% −4%/ })).toBeInTheDocument();
  expect(within(table).getByRole("row", { name: /Chennai 610 .*50% Not enough history/ })).toBeInTheDocument();
});

it("opens a warehouse to show what it sold and earned", async () => {
  api.branchSkus.mockResolvedValue({ location: "delhi", total: 30, offset: 0, limit: 25, skus: [
    { sku_id: "s1", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", units_sold: 208, gross_revenue: 62400, currency: "INR", returns: 4, group: "good" },
    { sku_id: "s2", sku_code: "DUP-RED", product_name: "Silk dupatta", variant: null, units_sold: 164, gross_revenue: null, currency: "INR", returns: 0, group: "new" },
  ] });
  renderTable();
  fireEvent.click(screen.getByRole("button", { name: "Show SKUs sold at Delhi" }));
  const detail = await screen.findByRole("table", { name: "SKUs sold at Delhi" });
  expect(api.branchSkus).toHaveBeenCalledWith("delhi", 90, 0, 25);
  expect(within(detail).getByText("Cotton kurta, Black M")).toBeInTheDocument();
  expect(within(detail).getByText("Good")).toBeInTheDocument();
  expect(within(detail).getByText("4 returned")).toBeInTheDocument();
  expect(within(detail).getByText("Amount unavailable")).toBeInTheDocument();
  expect(screen.getByText("1–25 of 30 SKUs")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() => expect(api.branchSkus).toHaveBeenLastCalledWith("delhi", 90, 25, 25));
});

it("counts sales with no warehouse name", () => {
  renderTable(84);
  expect(screen.getByText("84 sales records have no warehouse name, so they aren't in this comparison.")).toBeInTheDocument();
});

it("uses the workspace's word for a location", () => {
  renderTable(0, "store");
  expect(screen.getByRole("table", { name: "Sales by store" })).toBeInTheDocument();
});
