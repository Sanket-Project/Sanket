import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const products = vi.hoisted(() => ({ get: vi.fn(), remove: vi.fn() }));
const skus = vi.hoisted(() => ({ listAll: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: products }));
vi.mock("@/api/skus", () => ({ skusApi: skus }));
import { ProductDetailPage } from "@/pages/detail/ProductDetail";

const product = { id: "p1", tenant_id: "t", industry: "fashion", external_id: null, name: "Linen shirt", brand: null, category: "Shirts",
  subcategory: null, status: "active", attributes: {}, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" };
const sku = (id: string, lead: number | null) => ({ id, tenant_id: "t", product_id: "p1", industry: "fashion", sku_code: id, external_id: null, gtin: null,
  description: null, unit_cost: null, unit_price: null, currency: "INR", lead_time_days: lead, moq: 1, safety_stock: null, reorder_point: null,
  attributes: {}, is_active: true, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" });
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={["/workspace/products/p1"]}><Routes><Route path="/workspace/products/:id" element={<ProductDetailPage />} /></Routes></MemoryRouter>
</QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); products.get.mockResolvedValue(product); });

it("reports a product that could not be loaded instead of loading forever", async () => {
  products.get.mockRejectedValue(new Error("down"));
  skus.listAll.mockResolvedValue([]);
  show();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByRole("button", { name: "Retry product" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Product details" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Back to Products/ })).toBeInTheDocument();
});

it("says the SKU list is unavailable rather than that the product has none", async () => {
  skus.listAll.mockRejectedValue(new Error("down"));
  show();
  expect(await screen.findByText("Linen shirt")).toBeInTheDocument();
  expect(await screen.findByText("SKUs could not be loaded")).toBeInTheDocument();
  expect(screen.queryByText("No SKUs yet")).not.toBeInTheDocument();
});

it("lists this product's SKUs and leaves unknown lead time and margin unavailable", async () => {
  skus.listAll.mockResolvedValue([sku("A-1", null), { ...sku("OTHER", 9), product_id: "p2" }]);
  show();
  const table = await screen.findByRole("table", { name: "SKUs under this product" });
  expect(within(table).getByRole("rowheader", { name: /A-1/ })).toBeInTheDocument();
  expect(within(table).queryByText("OTHER")).not.toBeInTheDocument();
  const lead = screen.getByText("Average lead time").closest("div.group") as HTMLElement;
  expect(within(lead).getByText("—")).toBeInTheDocument();
  expect(within(lead).getByText("No SKU has a lead time")).toBeInTheDocument();
});
