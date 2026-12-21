import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), listAll: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: api }));
vi.mock("@/api/skus", () => ({ skusApi: { list: async () => [], listAll: async () => [] } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { ProductsPage } from "@/pages/Products";

const rows = Array.from({ length: 160 }, (_, i) => ({ id: String(i), name: `Product ${i}`,
  status: "active", category: "Shirts", industry: "fashion", attributes: {},
  updated_at: "2026-10-28T00:00:00Z", created_at: "2026-10-28T00:00:00Z" }));
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: {
  queries: { retry: false, retryDelay: 0 },
} })}><MemoryRouter><ProductsPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); api.list.mockResolvedValue(rows.slice(0, 100)); api.listAll.mockResolvedValue(rows); });

it("counts every product and lets users page and search the entire catalogue", async () => {
  show();
  expect((await screen.findAllByText("160", {}, { timeout: 2000 })).length).toBeGreaterThan(0);
  expect(screen.getByText("Product 0")).toBeInTheDocument();
  expect(screen.queryByText("Product 159")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(screen.queryByText("Product 0")).not.toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("Search name, brand, category…"), { target: { value: "Product 159" } });
  expect(await screen.findByText("Product 159")).toBeInTheDocument();
});

it("reports catalogue errors instead of claiming the catalogue is empty", async () => {
  api.list.mockRejectedValue(new Error("Unavailable"));
  api.listAll.mockRejectedValue(new Error("Unavailable"));
  show();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText(/catalogue could not be loaded/i)).toBeInTheDocument();
  expect(screen.queryByText("Your Product Catalogue is Empty")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Product Catalogue" })).toBeInTheDocument();
});

it("switches views with a labelled control and keeps selection checkboxes outside the open-product control", async () => {
  show();
  await screen.findByText("Product 0");
  const views = screen.getByRole("radiogroup", { name: "Catalogue view" });
  fireEvent.click(within(views).getByRole("radio", { name: "List" }));
  const box = screen.getByRole("checkbox", { name: "Select Product 0" });
  expect(box.closest("button")).toBeNull();
  fireEvent.click(box);
  expect(screen.getByText(/1 of 160 product selected/)).toBeInTheDocument(); // existing copy pluralises on the selected count
  expect(screen.getByRole("checkbox", { name: "Select all products on page" })).toBeInTheDocument();
});

const catchAll = { ...rows[0], id: "catch", name: "Imported items", external_id: "__imported__", category: "Imported" };
const sku = (id: string, product_id: string, is_active = true) => ({ id, sku_code: id, product_id, is_active, attributes: {} });

it("lists imported SKUs without a product in a notice, not as a product card", async () => {
  api.listAll.mockResolvedValue([...rows.slice(0, 3), catchAll]);
  const skus = await import("@/api/skus");
  const spy = vi.spyOn(skus.skusApi, "listAll").mockResolvedValue(
    [sku("a", "catch"), sku("b", "catch"), sku("c", "catch", false), sku("d", "0")] as never);
  show();
  await screen.findByText("Product 0");
  const notice = await screen.findByRole("status", { name: "SKUs without a product" });
  expect(within(notice).getByText(/2 SKUs have no product/)).toBeInTheDocument();
  expect(within(notice).getByRole("link", { name: "View these SKUs" })).toHaveAttribute("href", "/workspace/products/catch");
  expect(screen.queryByRole("button", { name: "Open Imported items" })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Imported" })).not.toBeInTheDocument();
  spy.mockRestore();
});

it("shows no notice once every active SKU belongs to a product", async () => {
  api.listAll.mockResolvedValue([...rows.slice(0, 3), catchAll]);
  const skus = await import("@/api/skus");
  const spy = vi.spyOn(skus.skusApi, "listAll").mockResolvedValue([sku("c", "catch", false), sku("d", "0")] as never);
  show();
  await screen.findByText("Product 0");
  await screen.findByText("1 SKU");
  expect(screen.queryByRole("status", { name: "SKUs without a product" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Open Imported items" })).not.toBeInTheDocument();
  spy.mockRestore();
});

it("shows SKU counts as unavailable when the SKU list fails, not as zero", async () => {
  const skus = await import("@/api/skus");
  // Persistent: the SKU query retries once.
  const spy = vi.spyOn(skus.skusApi, "listAll").mockRejectedValue(new Error("down"));
  show();
  await screen.findByText("Product 0");
  expect(await screen.findByText(/SKU counts are unavailable/)).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Catalogue view" })).getByRole("radio", { name: "List" }));
  expect(screen.getAllByText("—", { selector: "td *, td" }).length).toBeGreaterThan(0);
  spy.mockRestore();
});
