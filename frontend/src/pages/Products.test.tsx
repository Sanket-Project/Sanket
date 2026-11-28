import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), listAll: vi.fn(), organizeSummary: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: api }));
vi.mock("@/api/skus", () => ({ skusApi: { list: async () => [], listAll: async () => [] } }));
vi.mock("@/components/products/ProductCleanup", () => ({ ProductCleanup: () => null }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { ProductsPage } from "@/pages/Products";

const rows = Array.from({ length: 160 }, (_, i) => ({ id: String(i), name: `Product ${i}`,
  status: "active", category: "Shirts", industry: "fashion", attributes: {},
  updated_at: "2026-10-28T00:00:00Z", created_at: "2026-10-28T00:00:00Z" }));
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: {
  queries: { retry: false, retryDelay: 0 },
} })}><MemoryRouter><ProductsPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue(rows.slice(0, 100));
  api.listAll.mockResolvedValue(rows);
  api.organizeSummary.mockResolvedValue({ ungrouped_count: 0 });
});

it("invites the owner to organize items that aren't in a style yet", async () => {
  api.organizeSummary.mockResolvedValue({ ungrouped_count: 25 });
  show();
  const banner = await screen.findByRole("region", { name: "Items not in a style" });
  expect(within(banner).getByText("25 items aren't in a style yet. The Buying Sheet needs styles to plan buys.")).toBeInTheDocument();
  expect(within(banner).getByRole("link", { name: "Organize into styles" })).toHaveAttribute("href", "/workspace/products/organize");
  expect(within(banner).getByText("Or re-upload your catalog file. We'll group it for you.")).toBeInTheDocument();
});

it("shows no banner when every item is in a style", async () => {
  show();
  await screen.findByText("Product 0");
  expect(screen.queryByRole("region", { name: "Items not in a style" })).not.toBeInTheDocument();
});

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

it("marks the Single Product form's required fields with an asterisk", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "New Product" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByLabelText("Product Name")).toBeRequired();
  expect(within(dialog).getByLabelText("Category")).toBeRequired();
  expect(within(dialog).getAllByText("*", { selector: "span[aria-hidden='true']" }).length).toBeGreaterThanOrEqual(2);
});
