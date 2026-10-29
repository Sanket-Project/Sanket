import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const trends = vi.hoisted(() => ({ company: vi.fn(), catalogue: vi.fn(), companyRefresh: vi.fn() }));
vi.mock("@/api/trends", () => ({ trendsApi: trends }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
import { TrendAnalysisPage } from "@/pages/TrendAnalysis";

const data = { catalogue: { product_count: 2, sku_count: 3 }, period: { days: 28, start: "2026-09-29", end: "2026-10-26", previous_start: "2026-09-01" },
  sales: { status: "available", current_units: 120, previous_units: 0, change_pct: null, observations: 10, as_of: "2026-10-26",
    series: [{ date: "2026-10-19", units: 50 }, { date: "2026-10-26", units: 70 }],
    leaders: [{ sku_id: "a", sku_code: "TEE-M", product_name: "Tee", current_units: 70, previous_units: 0, change_pct: null }] },
  external: { status: "no_matches", as_of: null, items: [] } };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TrendAnalysisPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); trends.catalogue.mockResolvedValue({ items: [], total: 0, limit: 30, offset: 0 }); });

it("shows recorded sales with provenance and no invented change", async () => {
  trends.company.mockResolvedValue(data);
  show();
  const current = (await screen.findByText("Selected 28 days · units")).closest("div.group") as HTMLElement;
  expect(within(current).getByText("Recorded")).toBeInTheDocument();
  const change = screen.getByText("Change in sold units").closest("div.group") as HTMLElement;
  expect(within(change).getByText("—")).toBeInTheDocument();
  expect(within(change).getByText("A non-zero prior period is needed.")).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Top SKUs by units sold" })).toBeInTheDocument();
});

it("switches views with a labelled radio group", async () => {
  trends.company.mockResolvedValue(data);
  show();
  await screen.findByText("Company sales");
  expect(screen.queryByText("State")).not.toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Trend views" })).getByRole("radio", { name: "Regional insights" }));
  expect(screen.getByText("State")).toBeInTheDocument();
});

it("reports a failed load with a retry", async () => {
  trends.company.mockRejectedValue(new Error("down"));
  show();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Company trends could not be loaded")).toBeInTheDocument();
  expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
});
