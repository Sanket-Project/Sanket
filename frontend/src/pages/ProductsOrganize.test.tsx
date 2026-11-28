import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ organizeSuggestions: vi.fn(), organize: vi.fn(), listAll: vi.fn() }));
vi.mock("@/api/products", () => ({ productsApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
import { ProductsOrganizePage } from "@/pages/ProductsOrganize";

const sku = (id: string, color: string | null, size: string | null) => ({ id, sku_code: id, color, size, description: null });
const suggestions = {
  ungrouped_count: 4,
  groups: [{ key: "kora tee", name: "Kora Tee", category: null, brand: "Atelier Kora", skus: [sku("T-M", "Black", "M"), sku("T-L", "Black", "L")] }],
  leftovers: [sku("LOOSE-1", null, null)],
};
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={["/workspace/products/organize"]}><Routes>
    <Route path="/workspace/products/organize" element={<ProductsOrganizePage />} />
    <Route path="/workspace/products" element={<p>Products list</p>} />
  </Routes></MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.organizeSuggestions.mockResolvedValue(suggestions);
  api.listAll.mockResolvedValue([{ id: "p9", name: "Kaftans Edit", external_id: null }, { id: "ca", name: "Imported items", external_id: "__imported__" }]);
  api.organize.mockResolvedValue({ styles_created: 1, skus_moved: 2 });
});

it("needs a category, then creates the style with the ticked items", async () => {
  show();
  const group = await screen.findByRole("group", { name: "Kora Tee" });
  const create = screen.getByRole("button", { name: "Create 1 style" });
  expect(create).toBeDisabled();
  await userEvent.type(within(group).getByLabelText("Category"), "Tops");
  await userEvent.click(within(group).getByRole("checkbox", { name: "T-L" }));
  await userEvent.click(create);
  await waitFor(() => expect(api.organize).toHaveBeenCalledWith([
    { name: "Kora Tee", category: "Tops", brand: "Atelier Kora", sku_ids: ["T-M"] },
  ]));
  expect(await screen.findByText("Products list")).toBeInTheDocument();
});

it("adds a leftover to an existing style, never to Imported items", async () => {
  show();
  const leftover = await screen.findByRole("group", { name: "Not grouped" });
  const picker = within(leftover).getByLabelText("Add LOOSE-1 to");
  await waitFor(() => expect(within(picker).getByRole("option", { name: "Kaftans Edit" })).toBeInTheDocument());
  expect(within(picker).queryByRole("option", { name: "Imported items" })).not.toBeInTheDocument();
  await userEvent.selectOptions(picker, "product:p9");
  await userEvent.type(within(await screen.findByRole("group", { name: "Kora Tee" })).getByLabelText("Category"), "Tops");
  await userEvent.click(screen.getByRole("button", { name: "Create 1 style" }));
  await waitFor(() => expect(api.organize).toHaveBeenCalledWith([
    { name: "Kora Tee", category: "Tops", brand: "Atelier Kora", sku_ids: ["T-M", "T-L"] },
    { product_id: "p9", sku_ids: ["LOOSE-1"] },
  ]));
});

it("keeps the screen as it was and shows the server's message on failure", async () => {
  api.organize.mockRejectedValue({ response: { data: { detail: "Sku not found" } } });
  show();
  await userEvent.type(within(await screen.findByRole("group", { name: "Kora Tee" })).getByLabelText("Category"), "Tops");
  await userEvent.click(screen.getByRole("button", { name: "Create 1 style" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Sku not found");
  expect(screen.getByRole("group", { name: "Kora Tee" })).toBeInTheDocument();
});

it("says so when every item is already in a style", async () => {
  api.organizeSuggestions.mockResolvedValue({ ungrouped_count: 0, groups: [], leftovers: [] });
  show();
  expect(await screen.findByText("Every item is in a style.")).toBeInTheDocument();
});
