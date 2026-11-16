import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ search: vi.fn(), logout: vi.fn(), forecastXlsx: vi.fn(), toastError: vi.fn() }));
vi.mock("@/api/products", () => ({ catalogApi: { search: api.search } }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ logout: api.logout }) }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/api/export", () => ({ exportApi: { forecastXlsx: api.forecastXlsx } }));
vi.mock("react-hot-toast", () => ({ default: { error: api.toastError, success: vi.fn() } }));

import { QuickActions } from "./QuickActions";
import { useQuickActions } from "@/stores/quickActions";
import { useTheme } from "@/stores/theme";

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}{location.state ? ` ${JSON.stringify(location.state)}` : ""}</p>;
}
const mount = () => render(
  <MemoryRouter initialEntries={["/workspace"]}>
    <button type="button">Opener</button>
    <Routes><Route path="*" element={<Where />} /></Routes>
    <QuickActions />
  </MemoryRouter>,
);
const open = () => act(() => useQuickActions.getState().setOpen(true));
const dialog = () => screen.getByRole("dialog", { name: "Quick actions" });
const input = () => screen.getByRole("combobox", { name: /Search pages/ });
const activeOption = () => document.getElementById(input().getAttribute("aria-activedescendant") ?? "");

beforeEach(() => {
  api.search.mockReset();
  api.logout.mockReset();
  api.forecastXlsx.mockReset();
  api.toastError.mockReset();
  useQuickActions.setState({ open: false });
  useTheme.setState({ dark: false });
});

it("opens with Ctrl K, and closes with ⌘K", () => {
  mount();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(dialog()).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "K", metaKey: true });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("starts with actions then pages, with the field focused and the first action active", async () => {
  mount();
  open();
  await waitFor(() => expect(input()).toHaveFocus());
  expect(within(dialog()).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Actions", "Go to"]);
  expect(activeOption()).toHaveTextContent("Run hybrid forecast");
});

it("closes on Escape and returns focus to where it was", async () => {
  mount();
  const opener = screen.getByRole("button", { name: "Opener" });
  opener.focus();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  await waitFor(() => expect(input()).toHaveFocus());
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it("wraps around with the arrow keys", () => {
  mount();
  open();
  fireEvent.keyDown(input(), { key: "ArrowUp" });
  expect(activeOption()).toHaveTextContent("Profile");
  fireEvent.keyDown(input(), { key: "ArrowDown" });
  expect(activeOption()).toHaveTextContent("Run hybrid forecast");
});

it("opens a page with Enter", async () => {
  api.search.mockResolvedValue({ skus: [], products: [] });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "shortage" } });
  expect(activeOption()).toHaveTextContent("Shortage alerts");
  fireEvent.keyDown(input(), { key: "Enter" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByTestId("where")).toHaveTextContent("/workspace/alerts");
});

it("never searches the catalogue for a single character", async () => {
  mount();
  open();
  fireEvent.change(input(), { target: { value: "k" } });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(api.search).not.toHaveBeenCalled();
});

it("finds SKUs and products after a short pause, sending only the latest query", async () => {
  api.search.mockResolvedValue({
    skus: [{ id: "s1", sku_code: "KUR-104-M", product_id: "p1", product_name: "Kurta Indigo", is_active: true }],
    products: [{ id: "p1", name: "Kurta Indigo", external_id: "PRD-104", category: "Kurtas", sku_count: 4 }],
  });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "ku" } });
  fireEvent.change(input(), { target: { value: "kurt" } });
  const skus = await screen.findByRole("group", { name: "SKUs" });
  expect(api.search).toHaveBeenCalledTimes(1);
  expect(api.search).toHaveBeenCalledWith("kurt", expect.any(AbortSignal));
  expect(within(skus).getByRole("option")).toHaveTextContent("KUR-104-M");
  expect(within(screen.getByRole("group", { name: "Products" })).getByRole("option")).toHaveTextContent("PRD-104 · 4 SKUs");
  fireEvent.keyDown(input(), { key: "Enter" });
  expect(screen.getByTestId("where")).toHaveTextContent("/workspace/skus/s1");
});

it("says search is unavailable instead of claiming there are no matches", async () => {
  api.search.mockRejectedValue(new Error("down"));
  mount();
  open();
  fireEvent.change(input(), { target: { value: "kurt" } });
  expect(await screen.findByText("SKU and product search is unavailable. Pages and actions still work.")).toBeInTheDocument();
  expect(screen.queryByText(/No SKU or product matches/)).not.toBeInTheDocument();
});

it("says plainly when nothing in the catalogue matches", async () => {
  api.search.mockResolvedValue({ skus: [], products: [] });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "zzzz" } });
  expect(await screen.findByText("No SKU or product matches “zzzz”.")).toBeInTheDocument();
});

it("runs each action", () => {
  mount();
  const run = (label: RegExp) => { open(); fireEvent.click(screen.getByRole("option", { name: label })); };
  run(/Run hybrid forecast/);
  expect(screen.getByTestId("where")).toHaveTextContent('/workspace/forecasts/hybrid {"autoRun":true}');
  run(/Upload sales data/);
  expect(screen.getByTestId("where")).toHaveTextContent('/workspace/integrations {"openConnector":"csv_upload"}');
  run(/Refresh dashboard brief/);
  expect(screen.getByTestId("where")).toHaveTextContent('/workspace {"refreshBrief":true}');
  run(/Switch to dark mode/);
  expect(useTheme.getState().dark).toBe(true);
  run(/Sign out/);
  expect(screen.getByTestId("where")).toHaveTextContent("/login");
  expect(api.logout).toHaveBeenCalledTimes(1);
});

it("ranks an item named by the query above one that only lists it as a keyword", () => {
  api.search.mockResolvedValue({ skus: [], products: [] });
  mount();
  open();
  fireEvent.change(input(), { target: { value: "excel" } });
  const actions = within(screen.getByRole("group", { name: "Actions" })).getAllByRole("option").map((o) => o.textContent);
  expect(actions[0]).toMatch(/Download forecast \(Excel\)/);
  expect(actions[1]).toMatch(/Upload sales data/);
});

it("downloads the saved forecast as Excel without leaving the page", async () => {
  api.search.mockResolvedValue({ skus: [], products: [] });
  api.forecastXlsx.mockResolvedValue(undefined);
  mount();
  open();
  fireEvent.change(input(), { target: { value: "excel" } });
  fireEvent.keyDown(input(), { key: "Enter" });
  await waitFor(() => expect(api.forecastXlsx).toHaveBeenCalledWith("fashion"));
  expect(screen.getByTestId("where")).toHaveTextContent(/^\/workspace$/);
  expect(api.toastError).not.toHaveBeenCalled();
});

it("says when the forecast download fails", async () => {
  api.forecastXlsx.mockRejectedValue(new Error("404"));
  mount();
  open();
  fireEvent.click(screen.getByRole("option", { name: /Download forecast/ }));
  await waitFor(() => expect(api.toastError).toHaveBeenCalledWith("The forecast could not be downloaded. Open Forecasts to check the saved forecast."));
});

it("scrolls the active option into view as the arrow keys move it", () => {
  const scrolled: Element[] = [];
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); } as typeof Element.prototype.scrollIntoView;
  try {
    mount();
    open();
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    expect(scrolled.at(-1)).toBe(activeOption());
    expect(activeOption()).toHaveTextContent("Profile");
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

it("keeps the option you moved to highlighted when search results arrive above it", async () => {
  let deliver: (value: unknown) => void = () => {};
  api.search.mockReturnValue(new Promise((resolve) => { deliver = resolve; }));
  mount();
  open();
  fireEvent.change(input(), { target: { value: "sales" } });
  fireEvent.keyDown(input(), { key: "ArrowDown" });
  const chosen = activeOption()?.textContent;
  expect(chosen).toBeTruthy();
  await waitFor(() => expect(api.search).toHaveBeenCalled());
  await act(async () => { deliver({ skus: [{ id: "s9", sku_code: "SALES-1", product_id: "p9", product_name: "Sales kit", is_active: true }], products: [] }); });
  expect(await screen.findByRole("group", { name: "SKUs" })).toBeInTheDocument();
  expect(activeOption()?.textContent).toBe(chosen);
});

it("opens with Ctrl K on keyboard layouts where K types another letter", () => {
  mount();
  fireEvent.keyDown(window, { key: "л", code: "KeyK", ctrlKey: true });
  expect(dialog()).toBeInTheDocument();
});
