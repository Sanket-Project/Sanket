import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { PharmaBatchesPage } from "./PharmaBatches";
import { useAuthStore } from "@/stores/auth";

const api = vi.hoisted(() => ({ expiringBatches: vi.fn(), releaseBatch: vi.fn() }));
const industry = vi.hoisted(() => ({ current: "pharma" }));
vi.mock("@/api/pharma", () => ({ pharmaApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => industry.current }));

const batch = { id: "b1", sku_id: "s1", lot_number: "LOT-1", ndc_code: null, expiry_date: "2030-01-01", quantity_remaining: 10, cold_chain_required: false };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PharmaBatchesPage /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  industry.current = "pharma";
  useAuthStore.setState({ role: "owner" });
});

it("does not call a failed load zero batches", async () => {
  api.expiringBatches.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry batches" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(screen.queryByText(/0 batches/)).not.toBeInTheDocument();
});

it("names the lot in the release confirmation", async () => {
  api.expiringBatches.mockResolvedValue({ count: 1, batches: [batch] });
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "QA Release" }));
  expect(within(screen.getByRole("dialog")).getByText(/LOT-1/)).toBeInTheDocument();
});

it("keeps the expiry windows and refetches for the chosen one", async () => {
  api.expiringBatches.mockResolvedValue({ count: 0, batches: [] });
  renderPage();
  await userEvent.click(await screen.findByRole("radio", { name: "≤ 30d" }));
  await waitFor(() => expect(api.expiringBatches).toHaveBeenCalledWith(30));
});

it("does not offer an industry switch outside a pharma workspace", async () => {
  industry.current = "fashion";
  api.expiringBatches.mockResolvedValue({ count: 0, batches: [] });
  renderPage();
  expect(await screen.findByText("Pharma industry required")).toBeInTheDocument();
  expect(screen.queryByText(/Switch/)).not.toBeInTheDocument();
});
