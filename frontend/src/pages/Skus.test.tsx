import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { Sku } from "@/types/api";
import { averageMargin } from "@/utils/skuMetrics";

const api = vi.hoisted(() => ({ listAll: vi.fn(), list: vi.fn(), deleteAll: vi.fn(), deleteMany: vi.fn(), bulkCreate: vi.fn() }));
vi.mock("@/api/skus", () => ({ skusApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { SkusPage } from "@/pages/Skus";

const sku = (over: Partial<Sku>): Sku => ({ id: "s1", tenant_id: "t", product_id: "p", industry: "fashion", sku_code: "TEE-M",
  external_id: null, gtin: null, description: "Tee", unit_cost: 40, unit_price: 100, currency: "INR", lead_time_days: 14, moq: 1,
  safety_stock: 10, reorder_point: 12, attributes: {}, is_active: true, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z", ...over });
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })}><MemoryRouter><SkusPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => vi.clearAllMocks());

it("averages margin over priced SKUs only", () => {
  expect(averageMargin([sku({}), sku({ id: "s2", unit_price: null })])).toEqual({ value: 60, priced: 1 });
  expect(averageMargin([sku({ unit_price: null })])).toEqual({ value: null, priced: 0 });
});

it("reads the whole catalogue and reports margin as unavailable when nothing is priced", async () => {
  api.listAll.mockResolvedValue(Array.from({ length: 250 }, (_, i) => sku({ id: `s${i}`, sku_code: `SKU-${i}`, unit_price: null })));
  show();
  const total = (await screen.findByText("Total SKUs")).closest("div.group") as HTMLElement;
  expect(within(total).getByText("250")).toBeInTheDocument();
  const margin = screen.getByText("Average margin").closest("div.group") as HTMLElement;
  expect(within(margin).getByText("—")).toBeInTheDocument();
  expect(within(margin).getByText("No SKU has both a price and a cost")).toBeInTheDocument();
  expect(api.list).not.toHaveBeenCalled();
});

it("reports a failed load instead of an empty catalogue", async () => {
  api.listAll.mockRejectedValue(new Error("down"));
  show();
  const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
  expect(within(alert).getByRole("button", { name: "Retry SKUs" })).toBeInTheDocument();
  expect(screen.queryByText("Your SKU Catalogue is Empty")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "SKU Catalogue" })).toBeInTheDocument();
});

it("lists SKUs in a selectable table with unpriced rows sorted last", async () => {
  api.listAll.mockResolvedValue([sku({ id: "a", sku_code: "A", unit_price: null }), sku({ id: "b", sku_code: "B", unit_price: 50 }), sku({ id: "c", sku_code: "C", unit_price: 90 })]);
  show();
  await screen.findByText("Total SKUs");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Catalogue view" })).getByRole("radio", { name: "List" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Sort SKUs" }), { target: { value: "unit_price" } });
  const codes = screen.getAllByRole("rowheader").map((c) => c.textContent);
  expect(codes.map((t) => t?.match(/^[ABC]/)?.[0])).toEqual(["C", "B", "A"]);
  expect(screen.getByRole("checkbox", { name: "Select A" }).closest("button")).toBeNull();
});
