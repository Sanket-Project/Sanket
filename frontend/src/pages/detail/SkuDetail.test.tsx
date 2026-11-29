import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

// jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one to mount.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const skus = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), remove: vi.fn() }));
const forecasts = vi.hoisted(() => ({ generate: vi.fn() }));
const products = vi.hoisted(() => ({ get: vi.fn(), listAll: vi.fn(), organize: vi.fn() }));
vi.mock("@/api/skus", () => ({ skusApi: skus }));
vi.mock("@/api/forecasts", () => ({ forecastsApi: forecasts }));
vi.mock("@/api/products", () => ({ productsApi: products }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { SkuDetailPage } from "@/pages/detail/SkuDetail";

const sku = { id: "s1", tenant_id: "t", product_id: "p", industry: "fashion", sku_code: "TEE-M", external_id: null, gtin: null, description: "Tee",
  unit_cost: 40, unit_price: 100, currency: "INR", lead_time_days: null, moq: 1, safety_stock: 10, reorder_point: 12, attributes: {}, is_active: true,
  created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z" };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={["/workspace/skus/s1"]}><Routes><Route path="/workspace/skus/:id" element={<SkuDetailPage />} /></Routes></MemoryRouter>
</QueryClientProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  skus.get.mockResolvedValue(sku);
  forecasts.generate.mockResolvedValue({ rows: [
    { sku_id: "s1", forecast_date: "2026-11-02", p10: 0, p50: 0, p90: 2 },
    { sku_id: "s1", forecast_date: "2026-11-09", p10: 3, p50: 5, p90: 8 },
  ] });
  products.get.mockResolvedValue({ id: "p", name: "Kora Tee", external_id: "style:kora tee" });
  products.listAll.mockResolvedValue([
    { id: "p", name: "Kora Tee", external_id: "style:kora tee" },
    { id: "p2", name: "Kora Tee Classic", external_id: null },
    { id: "ca", name: "Imported items", external_id: "__imported__" },
  ]);
});

it("edits buying details with plain explanations and keeps other attributes server-side", async () => {
  skus.update.mockResolvedValue(sku);
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Edit buying details" }));
  expect(screen.getByText("Days from placing an order to stock arriving.")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Lead time (days)"), "21");
  await userEvent.clear(screen.getByLabelText("MOQ"));
  await userEvent.type(screen.getByLabelText("MOQ"), "6");
  await userEvent.type(screen.getByLabelText("Colour"), "Olive");
  await userEvent.click(screen.getByRole("button", { name: "Save buying details" }));
  await waitFor(() => expect(skus.update).toHaveBeenCalledWith("s1", {
    unit_cost: 40, unit_price: 100, lead_time_days: 21, moq: 6, safety_stock: 10, reorder_point: 12,
    description: "Tee", attributes: { color: "Olive", size: null } }));
});

it("shows the parent style and moves the SKU to another one", async () => {
  products.organize.mockResolvedValue({ styles_created: 0, skus_moved: 1 });
  show();
  expect(await screen.findByRole("link", { name: "Kora Tee" })).toHaveAttribute("href", "/workspace/products/p");
  await userEvent.click(screen.getByRole("button", { name: "Change…" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.click(within(dialog).getByRole("combobox", { name: "Style" }));
  expect(await screen.findByRole("option", { name: "Kora Tee Classic" })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Imported items" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("option", { name: "Kora Tee Classic" }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Move" }));
  await waitFor(() => expect(products.organize).toHaveBeenCalledWith([{ product_id: "p2", sku_ids: ["s1"] }]));
});

it("marks every key figure's provenance and leaves an unknown lead time neutral", async () => {
  show();
  const lead = (await screen.findByText("Lead time")).closest("div.group") as HTMLElement;
  expect(within(lead).getByText("—")).toBeInTheDocument();
  expect(within(lead).getByText("No lead time recorded")).toBeInTheDocument();
  expect(screen.queryByText("Short lead time")).not.toBeInTheDocument();
  expect(screen.getAllByText("Recorded").length).toBeGreaterThanOrEqual(6);
});

it("uses the model-interval chart contract and invents no growth percentage from a zero start", async () => {
  show();
  expect((await screen.findAllByText("Model estimate range")).length).toBeGreaterThan(0);
  expect(screen.queryByText(/over horizon/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Optimistic|Conservative/)).not.toBeInTheDocument();
  expect(screen.getByRole("radiogroup", { name: "Forecast horizon" })).toBeInTheDocument();
});

it("reports a SKU that could not be loaded instead of loading forever", async () => {
  skus.get.mockRejectedValue(new Error("down"));
  show();
  expect(within(await screen.findByRole("alert")).getByRole("button", { name: "Retry SKU" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "SKU details" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Back to SKUs/ })).toBeInTheDocument();
});

it("shows money the way people write it, not the API's four decimal places", async () => {
  skus.get.mockResolvedValue({ ...sku, unit_cost: "1850.0000", unit_price: "4990.5000" });
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Edit buying details" }));
  expect(screen.getByLabelText("Unit cost")).toHaveValue(1850);
  expect(screen.getByLabelText("Selling price")).toHaveValue(4990.5);
  expect((screen.getByLabelText("Unit cost") as HTMLInputElement).value).toBe("1850");
});
