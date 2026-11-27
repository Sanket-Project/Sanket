import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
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
vi.mock("@/api/skus", () => ({ skusApi: skus }));
vi.mock("@/api/forecasts", () => ({ forecastsApi: forecasts }));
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
