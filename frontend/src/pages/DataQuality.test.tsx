import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DataQualityPage } from "./DataQuality";

const api = vi.hoisted(() => ({ report: vi.fn(), fix: vi.fn() }));
vi.mock("@/api/dataQuality", () => ({ dataQualityApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

it("binds confirmed fixes to the reviewed preview token", async () => {
  api.report.mockResolvedValue({ health_score: 80, grade: "Review", checks_run: 12, issues_found: 1, critical: 0, warnings: 1,
    fixable_automatically: ["dedupe_sales"], findings: [{ key: "duplicates", label: "Duplicated sales", severity: "warning", count: 2,
      why_it_matters: "Double-counts sales", how_to_fix: "Remove identical copies", sample: [], autofix: "dedupe_sales" }] });
  api.fix.mockResolvedValue({ action: "dedupe_sales", rows_affected: 1, applied: false, preview_token: "bound-preview" });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DataQualityPage /></MemoryRouter></QueryClientProvider>);
  await userEvent.click(await screen.findByRole("button", { name: /Review auto-fix/i }));
  await userEvent.click(await screen.findByRole("button", { name: "Delete rows" }));
  await waitFor(() => expect(api.fix).toHaveBeenLastCalledWith("dedupe_sales", true, "bound-preview"));
});

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DataQualityPage /></MemoryRouter></QueryClientProvider>);
const reportWithSample = { health_score: 72, grade: "Review", checks_run: 8, issues_found: 1, critical: 1, warnings: 0, fixable_automatically: [],
  findings: [{ key: "duplicates", label: "Duplicated sales", severity: "critical", count: 1, why_it_matters: "Double-counts", how_to_fix: "Remove", sample: [{ sku_code: "REVIEW-001", copies: 2, note: null }], autofix: null }] };

it("shows a failed report as an error with retry instead of a permanent loader", async () => {
  api.report.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry checks" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
});

it("opens affected rows in a drawer and closes it", async () => {
  api.report.mockResolvedValue(reportWithSample);
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "Review rows" }));
  const drawer = await screen.findByRole("dialog", { name: "Duplicated sales" });
  expect(within(drawer).getByRole("table")).toHaveTextContent("REVIEW-001");
  await userEvent.click(within(drawer).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("labels the score as a heuristic and the counts as recorded", async () => {
  api.report.mockResolvedValue(reportWithSample);
  renderPage();
  expect(await screen.findByText("Heuristic")).toBeInTheDocument();
  expect(screen.getAllByText("Recorded")).toHaveLength(3);
});
