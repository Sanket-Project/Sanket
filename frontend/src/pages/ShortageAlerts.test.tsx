import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const alertsApi = vi.hoisted(() => ({ list: vi.fn(), listRules: vi.fn(), acknowledge: vi.fn(), resolve: vi.fn() }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/api/shortageAlerts", () => ({ shortageAlertsApi: alertsApi }));
vi.mock("@/api/decisions", () => ({ decisionsApi: { list: vi.fn().mockResolvedValue({ decisions: [] }) } }));
import { ShortageAlertsPage } from "./ShortageAlerts";

const alert = { id: "alert-1", title: "Low cover", message: "Review stock", severity: "warning", status: "open", risk_score: 0.7, coverage_days: null, trend_score: null, fired_at: "2026-10-27T00:00:00Z" };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><ShortageAlertsPage /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); alertsApi.list.mockResolvedValue([alert]); alertsApi.listRules.mockResolvedValue([]); });

it("offers an optional explanation while retaining the original risk and acknowledgment", async () => {
  show();
  await screen.findByText("Low cover");
  expect(screen.getByRole("complementary", { name: "AI summary" })).toBeInTheDocument();
  expect(screen.getByText("Risk: 70%")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Acknowledge" })).toBeInTheDocument();
});

it("reports a failed alerts load and leaves counts unavailable instead of zero", async () => {
  alertsApi.list.mockRejectedValue(new Error("down"));
  show();
  const failure = await screen.findByRole("alert");
  expect(within(failure).getByRole("button", { name: "Retry alerts" })).toBeInTheDocument();
  const critical = screen.getByText("Critical risks").closest("div.group") as HTMLElement;
  expect(within(critical).getByText("—")).toBeInTheDocument();
  expect(screen.queryByText("No stock risks need action")).not.toBeInTheDocument();
});

it("filters with labelled radio groups and resolves with a readable primary button", async () => {
  show();
  await screen.findByText("Low cover");
  // The old Resolve button carried text-white on the near-white bg-surface-2.
  expect(screen.getByRole("button", { name: "Resolve" })).not.toHaveClass("text-white");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Severity" })).getByRole("radio", { name: "Critical" }));
  await waitFor(() => expect(alertsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ severity: "critical" })));
});
