import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth";

const products = vi.hoisted(() => ({ get: vi.fn(), remove: vi.fn(), update: vi.fn() }));
const skus = vi.hoisted(() => ({ listAll: vi.fn(), create: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: products }));
vi.mock("@/api/skus", () => ({ skusApi: skus }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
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

it("edits the product's name and category", async () => {
  skus.listAll.mockResolvedValue([]);
  products.update.mockResolvedValue({ ...product, name: "Linen Shirt Classic" });
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = screen.getByRole("dialog", { name: "Edit product" });
  await userEvent.clear(within(dialog).getByLabelText("Name"));
  await userEvent.type(within(dialog).getByLabelText("Name"), "Linen Shirt Classic");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(products.update).toHaveBeenCalledWith("p1", {
    name: "Linen Shirt Classic", category: "Shirts", subcategory: undefined, brand: undefined, status: "active" }));
});

it("adds a variant with colour, size and buying figures", async () => {
  skus.listAll.mockResolvedValue([]);
  skus.create.mockResolvedValue({});
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Add variant" }));
  const dialog = screen.getByRole("dialog", { name: "Add variant" });
  await userEvent.type(within(dialog).getByLabelText("SKU code"), "LS-OLV-M");
  await userEvent.type(within(dialog).getByLabelText("Colour"), "Olive");
  await userEvent.type(within(dialog).getByLabelText("Size"), "M");
  await userEvent.type(within(dialog).getByLabelText("Unit cost"), "850");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add variant" }));
  await waitFor(() => expect(skus.create).toHaveBeenCalledWith("p1", {
    sku_code: "LS-OLV-M", unit_cost: 850, unit_price: undefined, lead_time_days: undefined,
    attributes: { color: "Olive", size: "M" } }));
});

it("offers no editing to viewers", async () => {
  skus.listAll.mockResolvedValue([]);
  useAuthStore.setState({ role: "viewer" });
  show();
  await screen.findByText("Linen shirt");
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add variant" })).not.toBeInTheDocument();
  useAuthStore.setState({ role: "admin" });
});

it("explains Imported items and links to Organize", async () => {
  skus.listAll.mockResolvedValue([]);
  products.get.mockResolvedValue({ ...product, name: "Imported items", external_id: "__imported__" });
  show();
  expect(await screen.findByText("This holds items that aren't in a style yet.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Organize into styles" })).toHaveAttribute("href", "/workspace/products/organize");
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
});
