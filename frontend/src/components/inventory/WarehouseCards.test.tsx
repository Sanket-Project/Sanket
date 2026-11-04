import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { LocationCoverage, WarehouseRow } from "@/api/inventory";
import { WarehouseCards } from "./WarehouseCards";
import { pickColumns, stockCell } from "./warehouseColumns";

const place = (name: string, units: number, over: Partial<WarehouseRow> = {}): WarehouseRow => ({
  code: name.toLowerCase(), name, raw_names: [name], kind: "unconfirmed", available_units: units, inbound_units: 0,
  sku_count: 10, needs_stock: 6, overstocked: 2, unknown: 0, as_of: "2026-10-28T00:00:00Z", ...over,
});
const level = (location: string, available_units: number) => ({ location, available_units, inbound_units: 0 });
const cover = (location: string, cover_days: number | null, status: LocationCoverage["status"]) => ({ location, cover_days, status }) as LocationCoverage;

it("shows units, what needs attention and when stock was updated", () => {
  render(<WarehouseCards rows={[place("Delhi", 4210), place("Pune", 1870, { as_of: null })]} selected="" onSelect={() => {}} />);
  const card = screen.getByRole("button", { name: /Delhi/ });
  expect(card).toHaveTextContent("4,210");
  expect(card).toHaveTextContent("6 SKUs need stock");
  expect(card).toHaveTextContent("2 overstocked");
  expect(card).toHaveTextContent("Updated 28 Oct");
  expect(screen.getByRole("button", { name: /Pune/ })).toHaveTextContent("No update date");
});

it("filters by a warehouse and clears on a second press", () => {
  const onSelect = vi.fn();
  const rows = [place("Delhi", 10), place("Pune", 5)];
  const { rerender } = render(<WarehouseCards rows={rows} selected="" onSelect={onSelect} />);
  fireEvent.click(screen.getByRole("button", { name: /Delhi/ }));
  expect(onSelect).toHaveBeenCalledWith("Delhi");
  rerender(<WarehouseCards rows={rows} selected="Delhi" onSelect={onSelect} />);
  expect(screen.getByRole("button", { name: /Delhi/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: /Delhi/ }));
  expect(onSelect).toHaveBeenLastCalledWith("");
});

it("keeps six warehouses as columns and folds the rest into Other", () => {
  const six = Array.from({ length: 6 }, (_, i) => place(`W${i}`, 100 - i));
  expect(pickColumns(six)).toEqual({ shown: six, other: [] });
  const seven = [...six, place("W6", 1)];
  const picked = pickColumns(seven);
  expect(picked.shown.map((row) => row.name)).toEqual(["W0", "W1", "W2", "W3", "W4"]);
  expect(picked.other.map((row) => row.name)).toEqual(["W5", "W6"]);
});

it("labels each stock cell in plain words", () => {
  const levels = [level("Delhi", 12), level(" delhi", 3), level("Pune", 88), level("Goa", 30), level("Agra", 5)];
  const coverage = [cover("Delhi", 2.8, "critical"), cover("Pune", 90, "excess"), cover("Goa", 35, "healthy"), cover("Agra", null, null)];
  expect(stockCell(levels, coverage, ["delhi"])).toEqual({ units: 15, label: "3 days, low", tone: "low" });
  expect(stockCell(levels, coverage, ["pune"])).toEqual({ units: 88, label: "Overstock", tone: "excess" });
  expect(stockCell(levels, coverage, ["goa"])).toEqual({ units: 30, label: "35 days", tone: "normal" });
  expect(stockCell(levels, coverage, ["agra"])).toEqual({ units: 5, label: "Cover unknown", tone: "muted" });
  expect(stockCell(levels, coverage, ["kochi"])).toEqual({ units: null, label: "Not stocked", tone: "muted" });
  expect(stockCell(levels, coverage, ["goa", "agra"])).toEqual({ units: 35, label: "", tone: "normal" });
});
