import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { DataCoverage, DataQualityReport } from "@/api/admin";

const { customerData, dataQuality, skus, imports } = vi.hoisted(() => ({
  customerData: vi.fn(),
  dataQuality: vi.fn(),
  skus: vi.fn(),
  imports: vi.fn(),
}));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customerData, dataQuality, skus, imports } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { DataTab } from "./DataTab";
import { TENANT_ID } from "./fixtures";
import { activeSession, withSupport } from "./supportTestUtils";

function coverage(overrides: Partial<DataCoverage> = {}): DataCoverage {
  return {
    active_skus: 120,
    products: 40,
    active_locations: 3,
    sales_rows: 52000,
    first_sale_at: "2025-01-06T00:00:00Z",
    last_sale_at: "2026-12-16T00:00:00Z",
    weeks_covered: 101,
    last_import_at: "2026-12-16T09:00:00Z",
    quality: { score: 82, grade: "B", critical: 0, warnings: 2, issues_found: 2 },
    quality_unavailable_reason: null,
    ...overrides,
  };
}

const report: DataQualityReport = {
  industry: "fashion",
  health_score: 82,
  grade: "B",
  checks_run: 12,
  issues_found: 1,
  critical: 0,
  warnings: 1,
  fixable_automatically: [],
  findings: [
    {
      key: "missing_price",
      label: "SKUs without a price",
      severity: "warning",
      count: 7,
      why_it_matters: "Revenue forecasts skip them",
      how_to_fix: "Add a price to each SKU",
    },
  ],
  generated_at: "2026-12-18T14:00:00Z",
};

const forbidden = Object.assign(new Error("403"), {
  isAxiosError: true,
  response: { status: 403, data: { detail: "A support session is required", code: "support_session_required" } },
});

beforeEach(() => {
  for (const mock of [customerData, dataQuality, skus, imports]) mock.mockReset();
  customerData.mockResolvedValue(coverage());
  dataQuality.mockResolvedValue(report);
  skus.mockResolvedValue({
    items: [
      { sku_id: "k1", sku_code: "KR-001", product_name: "Linen kurta", category: "Kurtas", is_active: true, created_at: "2026-10-01T00:00:00Z" },
    ],
    total: 1,
  });
  imports.mockResolvedValue({
    items: [
      { audit_id: 9, action: "import.confirmed", user_email: "owner@acme.example", occurred_at: "2026-12-16T09:00:00Z", detail: { rows: 1200, file_name: "sales.xlsx" } },
    ],
    total: 1,
  });
});

it("shows coverage figures and warns under 12 weeks", async () => {
  customerData.mockResolvedValue(coverage({ weeks_covered: 8 }));
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />));
  expect(await screen.findByText("52,000")).toBeInTheDocument();
  expect(screen.getByText("82 of 100")).toBeInTheDocument();
  expect(screen.getByText("Grade B · 2 issues")).toBeInTheDocument();
  expect(screen.getByText("Under 12 weeks of history: forecasts stay rough until more sales arrive.")).toBeInTheDocument();
});

it("explains a missing quality score", async () => {
  customerData.mockResolvedValue(coverage({ quality: null, quality_unavailable_reason: "The audit could not run." }));
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />));
  expect(await screen.findByText("The audit could not run.")).toBeInTheDocument();
});

it("shows the form instead of a gated section without a session", async () => {
  const showForm = vi.fn();
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />, { session: null, showForm }));
  await screen.findByText("52,000");
  for (const title of ["Data quality findings", "SKUs", "Import history"]) {
    const section = screen.getByRole("region", { name: title });
    expect(within(section).getByText("Open a support session to see this.")).toBeInTheDocument();
  }
  expect(dataQuality).not.toHaveBeenCalled();
  expect(skus).not.toHaveBeenCalled();
  expect(imports).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByRole("region", { name: "SKUs" })).getByRole("button", { name: "Open a support session" }));
  expect(showForm).toHaveBeenCalledTimes(1);
});

it("tells a role that cannot open sessions why the section is hidden", async () => {
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />, { session: null, canOpen: false }));
  await screen.findByText("52,000");
  expect(screen.getAllByText("Your role cannot open support sessions.")).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Open a support session" })).not.toBeInTheDocument();
});

it("shows findings, SKUs and imports inside a session", async () => {
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />, { session: activeSession }));
  const findings = await screen.findByRole("region", { name: "Data quality findings" });
  expect(await within(findings).findByText("SKUs without a price")).toBeInTheDocument();
  expect(within(findings).getByText("Revenue forecasts skip them")).toBeInTheDocument();
  expect(within(findings).getByText("Add a price to each SKU")).toBeInTheDocument();
  const skuSection = screen.getByRole("region", { name: "SKUs" });
  expect(await within(skuSection).findByText("KR-001")).toBeInTheDocument();
  expect(within(skuSection).getByText("Linen kurta")).toBeInTheDocument();
  const history = screen.getByRole("region", { name: "Import history" });
  expect(await within(history).findByText("owner@acme.example")).toBeInTheDocument();
  expect(within(history).getByText("rows: 1200 · file_name: sales.xlsx")).toBeInTheDocument();
});

it("searches SKUs by code or name", async () => {
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />, { session: activeSession }));
  const skuSection = await screen.findByRole("region", { name: "SKUs" });
  await within(skuSection).findByText("KR-001");
  await userEvent.type(within(skuSection).getByRole("searchbox", { name: "Search SKUs" }), "kurta");
  await act(() => new Promise((resolve) => setTimeout(resolve, 250))); // the 200 ms debounce
  expect(skus).toHaveBeenLastCalledWith(TENANT_ID, { q: "kurta", page: 1, page_size: 25 }, expect.anything());
  expect(await within(skuSection).findByText("KR-001")).toBeInTheDocument();
});

it("asks again when the server says the session is gone", async () => {
  skus.mockRejectedValue(forbidden);
  renderAdmin(withSupport(<DataTab tenantId={TENANT_ID} />, { session: activeSession }));
  const skuSection = await screen.findByRole("region", { name: "SKUs" });
  expect(await within(skuSection).findByText("Open a support session to see this.")).toBeInTheDocument();
});
