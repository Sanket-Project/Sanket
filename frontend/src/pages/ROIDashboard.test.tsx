import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RoiLine, RoiSummary, WorkingCapitalAuditResult } from "@/api/roi";
import { useAuthStore } from "@/stores/auth";
import { useCurrencyStore } from "@/stores/currency";

const api = vi.hoisted(() => ({ summary: vi.fn(), workingCapitalAudit: vi.fn() }));
vi.mock("@/api/roi", () => ({ roiApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { ROIDashboardPage } from "@/pages/ROIDashboard";

const line = (over: Partial<RoiLine>): RoiLine => ({
  key: "k", label: "Line", tier: "estimated_at_approval", value: 0, unit: "currency",
  currency: "INR", values_by_currency: { INR: 0 }, additive: true, basis: "basis",
  evidence_count: 0, details: [], ...over,
});

describe("Working capital audit", () => {
  beforeEach(() => { api.workingCapitalAudit.mockReset(); });

  it("explains audit access to viewers and still offers the blank template", () => {
    api.summary.mockResolvedValue(summary([]));
    const previousRole = useAuthStore.getState().role;
    act(() => useAuthStore.setState({ role: "viewer" }));
    try {
      renderPage();
      const audit = within(screen.getByRole("region", { name: "Working capital audit" }));
      expect(audit.getByText(/workspace edit access/i)).toBeInTheDocument();
      expect(audit.getByRole("button", { name: "Run audit" })).toBeDisabled();
      expect(audit.getByLabelText(/Choose a weekly SKU CSV/)).toBeDisabled();
      expect(audit.getByRole("link", { name: "Download CSV template" })).toBeInTheDocument();
    } finally {
      act(() => useAuthStore.setState({ role: previousRole }));
    }
  });

  it("runs a selected CSV while the ledger is unavailable and shows validation feedback", async () => {
    api.summary.mockRejectedValue(new Error("down"));
    let failUpload: (error: unknown) => void = () => undefined;
    api.workingCapitalAudit.mockReturnValue(new Promise((_, reject) => { failUpload = reject; }));

    renderPage();
    const audit = within(screen.getByRole("region", { name: "Working capital audit" }));
    const submit = audit.getByRole("button", { name: "Run audit" });
    expect(submit).toBeDisabled();
    expect(audit.getByRole("link", { name: "Download CSV template" })).toHaveAttribute("download", "working-capital-audit.csv");

    const file = new File(["sku_id,week,units_sold\nA,2025-07-07,10"], "weekly.csv");
    fireEvent.change(audit.getByLabelText(/Choose a weekly SKU CSV/), { target: { files: [file] } });
    expect(audit.getByText("weekly.csv")).toBeInTheDocument();
    fireEvent.click(submit);
    expect(await audit.findByRole("status")).toHaveTextContent(/Running the simulation/);
    expect(submit).toBeDisabled();
    expect(api.workingCapitalAudit).toHaveBeenCalledWith(file);

    await act(async () => failUpload({ response: { status: 422, data: { detail: "SKU A needs 52 complete weeks." } } }));
    expect(await audit.findByRole("alert")).toHaveTextContent("SKU A needs 52 complete weeks.");
    expect(submit).toBeEnabled();
    expect(screen.getByRole("button", { name: "Retry ledger" })).toBeInTheDocument();
  });

  it("shows the simulation period, stockout trade-offs, and separate currency amounts", async () => {
    api.summary.mockResolvedValue(summary([]));
    const result: WorkingCapitalAuditResult = {
      provenance: "simulated", forecast_model: "chronos2", first_week: "2026-01-05", last_week: "2026-02-23",
      sku_count: 2, weeks: 8,
      assumptions: { demand_source: "recorded_sales", baseline_source: "uploaded_orders", opening_pipeline: "empty_for_both",
        holding_cost_rate: 0.2, lead_time_rounding: "ceil_days_to_weeks", review_period_days: 7 },
      baseline: { unmet_units: 10, stockout_weeks: 3, fill_rate_pct: 90 },
      sanket: { unmet_units: 12, stockout_weeks: 2, fill_rate_pct: 88 },
      savings: { unmet_units_avoided: -2, stockout_weeks_avoided: 1, fill_rate_delta_pct: -2 },
      currencies: [
        { currency: "INR", sku_count: 1, missing_unit_cost_skus: 0, missing_stockout_cost_skus: 1,
          baseline: { average_inventory_value: 1500, holding_cost: 70, stockout_cost: null },
          sanket: { average_inventory_value: 1300, holding_cost: 60, stockout_cost: null },
          savings: { working_capital_released: 200, holding_cost_saved: 10, stockout_cost_saved: null } },
        { currency: "USD", sku_count: 1, missing_unit_cost_skus: 1, missing_stockout_cost_skus: 1,
          baseline: { average_inventory_value: null, holding_cost: null, stockout_cost: null },
          sanket: { average_inventory_value: null, holding_cost: null, stockout_cost: null },
          savings: { working_capital_released: null, holding_cost_saved: null, stockout_cost_saved: null } },
      ],
      warnings: [{ code: "availability_missing", message: "Availability is missing for two SKU-weeks." }],
    };
    api.workingCapitalAudit.mockResolvedValue(result);

    renderPage();
    const audit = within(screen.getByRole("region", { name: "Working capital audit" }));
    fireEvent.change(audit.getByLabelText(/Choose a weekly SKU CSV/), {
      target: { files: [new File(["data"], "weekly.csv", { type: "text/csv" })] },
    });
    fireEvent.click(audit.getByRole("button", { name: "Run audit" }));

    expect(await audit.findByRole("heading", { name: "Simulation results" })).toBeInTheDocument();
    expect(audit.getByText(/5 Jan 2026.+23 Feb 2026/)).toBeInTheDocument();
    expect(audit.getByText("2 more units")).toBeInTheDocument();
    expect(audit.getByText("1 fewer SKU-week")).toBeInTheDocument();
    expect(audit.getByText("2 percentage points lower")).toBeInTheDocument();
    expect(within(audit.getByRole("region", { name: "Inventory costs in INR" })).getByText("INR 200.00 lower")).toBeInTheDocument();
    const usd = within(audit.getByRole("region", { name: "Inventory costs in USD" }));
    expect(usd.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(usd.getByText(/Unit cost is missing for 1 SKU\./)).toBeInTheDocument();
    expect(audit.getByText("Availability is missing for two SKU-weeks.")).toBeInTheDocument();
  });
});

const summary = (lines: RoiLine[], currencies = ["INR"]): RoiSummary => {
  const tier = (key: RoiLine["tier"], label: string, status: string) => ({
    label, status, lines: lines.filter((l) => l.tier === key),
  });
  return {
    industry: "fashion",
    window_days: 90,
    currency: currencies.length === 1 ? currencies[0] : null,
    currencies,
    tiers: {
      opportunity: tier("opportunity", "Open recommendations — forecast-based estimates of what is at stake", "estimate"),
      estimated_at_approval: tier("estimated_at_approval", "Estimated when you approved — not observed savings", "estimate"),
      observed: tier("observed", "Observed outcomes", "not_measurable"),
    },
    lines,
    adoption: { recommendations_accepted: 1, recommendations_open: 1 },
    caveat: "Approving a recommendation is a decision, not an outcome.",
  };
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ROIDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("ROI dashboard (audit F10)", () => {
  beforeEach(() => act(() => useCurrencyStore.setState({ display: "source", manualRate: null })));

  it("labels approval figures as estimates and realised savings as not measurable", async () => {
    api.summary.mockResolvedValue(summary([
      line({ key: "working_capital_vs_baseline", label: "Working capital below baseline", value: 8000,
        values_by_currency: { INR: 8000 } }),
      line({ key: "carrying_cost_implied", label: "Carrying cost implied", value: 230,
        values_by_currency: { INR: 230 }, additive: false }),
      line({ key: "realized_savings", label: "Realised savings", tier: "observed", value: null,
        currency: null, values_by_currency: {}, basis: "No goods receipt is recorded." }),
    ]));

    renderPage();

    expect(await screen.findByText(/Estimated when you approved — not observed savings/)).toBeInTheDocument();
    const realised = screen.getByText("Realised savings").closest("button");
    expect(realised?.textContent).toMatch(/Not measurable yet/);
    expect(screen.getByText(/derived — not additional/i)).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/not modelled, not projected|Total value realised|What SANKET saved you/i);
  });

  it("gives each ledger tier its own named band, with its status beside the title", async () => {
    api.summary.mockResolvedValue(summary([
      line({ key: "working_capital_vs_baseline", label: "Working capital below baseline", value: 8000,
        values_by_currency: { INR: 8000 } }),
    ]));
    renderPage();
    const band = await screen.findByRole("region", { name: "Estimated when you approved — not observed savings" });
    expect(within(band).getByText("Working capital below baseline")).toBeInTheDocument();
  });

  it("shows money per currency rather than one total", async () => {
    api.summary.mockResolvedValue(summary([
      line({ key: "working_capital_vs_baseline", label: "Working capital below baseline", value: null,
        currency: null, values_by_currency: { INR: 8000, USD: 8000 } }),
    ], ["INR", "USD"]));

    renderPage();

    expect(await screen.findByText("₹8K · $8K")).toBeInTheDocument();
  });
  it("reports a failed ledger load instead of loading forever", async () => {
    api.summary.mockRejectedValue(new Error("down"));
    renderPage();
    const retry = await screen.findByRole("button", { name: "Retry ledger" });
    expect(retry.closest("[role='alert']")).toHaveTextContent(/ROI ledger could not be loaded/);
  });

  it("changes the window with a labelled radio group and discloses evidence with aria-expanded", async () => {
    api.summary.mockResolvedValue(summary([line({ key: "working_capital_vs_baseline", label: "Working capital below baseline", value: 8000,
      values_by_currency: { INR: 8000 }, details: [{ sku_code: "A", units: 3 }] })]));
    renderPage();
    const toggle = (await screen.findByText("Working capital below baseline")).closest("button")!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("table", { name: "Evidence for Working capital below baseline" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Ledger window" })).getByRole("radio", { name: "30 days" }));
    await waitFor(() => expect(api.summary).toHaveBeenLastCalledWith(30));
  });
});
