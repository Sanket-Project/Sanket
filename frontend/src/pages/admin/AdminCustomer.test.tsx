import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupportSession } from "@/api/admin";

const api = vi.hoisted(() => ({
  customer: vi.fn(),
  customerUsers: vi.fn(),
  activeSupportSession: vi.fn(),
  openSupportSession: vi.fn(),
  endSupportSession: vi.fn(),
  customerData: vi.fn(),
  dataQuality: vi.fn(),
  skus: vi.fn(),
  imports: vi.fn(),
}));
const { customer, customerUsers } = api;
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, ...api } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { AdminCustomerPage } from "./AdminCustomer";
import { detail, member, TENANT_ID } from "./customer/fixtures";

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="Location">{location.pathname}</output>;
}

function renderPage(route = `/admin/customers/${TENANT_ID}`) {
  return renderAdmin(
    <Routes>
      <Route
        path="customers/:id/:tab?"
        element={
          <>
            <AdminCustomerPage />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
  api.activeSupportSession.mockResolvedValue({ session: null });
  api.customerData.mockResolvedValue({
    active_skus: 120, products: 40, active_locations: 3, sales_rows: 52000,
    first_sale_at: "2025-01-06T00:00:00Z", last_sale_at: "2026-12-16T00:00:00Z", weeks_covered: 101,
    last_import_at: "2026-12-16T09:00:00Z", quality: null, quality_unavailable_reason: "Not audited yet.",
  });
  api.dataQuality.mockResolvedValue({
    industry: "fashion", health_score: 90, grade: "A", checks_run: 10, issues_found: 0, critical: 0, warnings: 0,
    fixable_automatically: [], findings: [], generated_at: "2026-12-18T14:00:00Z",
  });
  api.skus.mockResolvedValue({
    items: [{ sku_id: "k1", sku_code: "KR-001", product_name: "Linen kurta", category: null, is_active: true, created_at: "2026-10-01T00:00:00Z" }],
    total: 1,
  });
  api.imports.mockResolvedValue({ items: [], total: 0 });
});

afterEach(() => {
  vi.useRealTimers();
});

const sessionEnding = (msFromNow: number): SupportSession => ({
  session_id: "55555555-5555-4555-8555-555555555555",
  tenant_id: TENANT_ID,
  reason: "Customer reported missing SKUs after import",
  expires_at: new Date(Date.now() + msFromNow).toISOString(),
});

it("heads the page with the name, industry and status", async () => {
  customer.mockResolvedValue(detail());
  renderPage();
  expect(await screen.findByRole("heading", { level: 1, name: "Acme Apparel" })).toBeInTheDocument();
  expect(screen.getByText("Apparel & Fashion · Active")).toBeInTheDocument();
});

it("links to the console's own audit entries for this workspace", async () => {
  customer.mockResolvedValue(detail());
  renderPage();
  const link = await screen.findByRole("link", { name: "Console actions on this workspace" });
  expect(link).toHaveAttribute("href", `/admin/audit?tenant=${TENANT_ID}`);
});

it("keeps the profile when the summary is unavailable", async () => {
  customer.mockResolvedValue(
    detail({
      summary: null,
      summary_unavailable_reason: "PLATFORM_DATABASE_URL is not configured",
      observed_at: null,
    }),
  );
  renderPage();
  expect(await screen.findByText("PLATFORM_DATABASE_URL is not configured")).toBeInTheDocument();
  expect(screen.getByText("Customer summary")).toBeInTheDocument();
  const profileList = screen.getByRole("region", { name: "Profile" });
  expect(within(profileList).getByText("acme-apparel")).toBeInTheDocument();
  expect(within(profileList).getByText("500")).toBeInTheDocument();
});

it("switches tabs through the URL", async () => {
  customer.mockResolvedValue(detail());
  customerUsers.mockResolvedValue({ members: [member()], pending_invites: [] });
  renderPage();
  await screen.findByRole("heading", { level: 1, name: "Acme Apparel" });
  expect(screen.getByLabelText("Location")).toHaveTextContent(`/admin/customers/${TENANT_ID}`);

  await userEvent.click(screen.getByRole("button", { name: "Users" }));

  expect(screen.getByLabelText("Location")).toHaveTextContent(`/admin/customers/${TENANT_ID}/users`);
  expect(await screen.findByText("owner@acme.example")).toBeInTheDocument();
});

it("opens the tab the URL names", async () => {
  customer.mockResolvedValue(detail());
  customerUsers.mockResolvedValue({ members: [member()], pending_invites: [] });
  renderPage(`/admin/customers/${TENANT_ID}/users`);
  expect(await screen.findByText("owner@acme.example")).toBeInTheDocument();
});

it("says so when the URL names a tab that does not exist", async () => {
  customer.mockResolvedValue(detail());
  renderPage(`/admin/customers/${TENANT_ID}/billing`);
  expect(await screen.findByText("There is no “billing” tab.")).toBeInTheDocument();
});

it("says the customer was not found on a 404", async () => {
  customer.mockRejectedValue(
    Object.assign(new Error("404"), { isAxiosError: true, response: { status: 404, data: { detail: "Not Found" } } }),
  );
  renderPage();
  expect(await screen.findByText("This was not found. It may have been removed.")).toBeInTheDocument();
});

it("shows the Data and Activity & audit tabs", async () => {
  customer.mockResolvedValue(detail());
  renderPage();
  await screen.findByRole("heading", { level: 1, name: "Acme Apparel" });
  const names = ["Overview", "Users", "Data", "Integrations", "Signals", "Activity & audit"];
  for (const name of names) expect(screen.getByRole("button", { name })).toBeInTheDocument();
});

it("confirms before opening and shows the banner", async () => {
  customer.mockResolvedValue(detail());
  const opened = sessionEnding(60 * 60 * 1000);
  api.openSupportSession.mockResolvedValue(opened);
  renderPage(`/admin/customers/${TENANT_ID}/data`);

  const skuSection = await screen.findByRole("region", { name: "SKUs" });
  expect(within(skuSection).getByText("Open a support session to see this.")).toBeInTheDocument();
  await userEvent.click(within(skuSection).getByRole("button", { name: "Open a support session" }));

  const reason = screen.getByLabelText(/Why do you need to see this customer's data\?/);
  await vi.waitFor(() => expect(reason).toHaveFocus());
  await userEvent.type(reason, "Customer reported missing SKUs after import");
  await userEvent.click(screen.getByRole("button", { name: "Open support session" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/You will see Acme Apparel's SKUs/)).toBeInTheDocument();

  api.activeSupportSession.mockResolvedValue({ session: opened });
  await userEvent.click(within(dialog).getByRole("button", { name: "Open session" }));

  expect(await screen.findByText(/^SUPPORT MODE · Acme Apparel · ends in (60:00|59:5\d)$/)).toBeInTheDocument();
  expect(await within(screen.getByRole("region", { name: "SKUs" })).findByText("KR-001")).toBeInTheDocument();
});

it("flips to ended at expiry and asks again", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const session = sessionEnding(3000);
  customer.mockResolvedValue(detail({ support_session: session }));
  api.activeSupportSession.mockResolvedValue({ session });
  renderPage(`/admin/customers/${TENANT_ID}/data`);

  const skuSection = await screen.findByRole("region", { name: "SKUs" });
  expect(await within(skuSection).findByText("KR-001")).toBeInTheDocument();
  expect(screen.getByText(/^SUPPORT MODE · Acme Apparel · ends in 00:0\d$/)).toBeInTheDocument();

  api.activeSupportSession.mockResolvedValue({ session: null });
  api.skus.mockRejectedValue(
    Object.assign(new Error("403"), {
      isAxiosError: true,
      response: { status: 403, data: { detail: "A support session is required", code: "support_session_required" } },
    }),
  );
  await act(async () => {
    vi.advanceTimersByTime(4000);
  });

  expect(await screen.findByText("Support session ended")).toHaveAttribute("role", "status");
  const after = screen.getByRole("region", { name: "SKUs" });
  expect(await within(after).findByText("Open a support session to see this.")).toBeInTheDocument();
  expect(within(after).queryByText("KR-001")).not.toBeInTheDocument();
});

it("hides gated data at expiry even while the server still answers", async () => {
  // The browser clock runs ahead of the server's: at the banner's zero the server still
  // reports the session and still serves the SKUs. The page goes by its own clock.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const session = sessionEnding(3000);
  customer.mockResolvedValue(detail({ support_session: session }));
  api.activeSupportSession.mockResolvedValue({ session });
  renderPage(`/admin/customers/${TENANT_ID}/data`);

  const skuSection = await screen.findByRole("region", { name: "SKUs" });
  expect(await within(skuSection).findByText("KR-001")).toBeInTheDocument();
  await act(async () => {
    vi.advanceTimersByTime(4000);
  });

  expect(await screen.findByText("Support session ended")).toHaveAttribute("role", "status");
  const after = screen.getByRole("region", { name: "SKUs" });
  expect(await within(after).findByText("Open a support session to see this.")).toBeInTheDocument();
  expect(within(after).queryByText("KR-001")).not.toBeInTheDocument();
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
  expect(within(screen.getByRole("region", { name: "SKUs" })).queryByText("KR-001")).not.toBeInTheDocument();
});

it("ends the session from the banner", async () => {
  const session = sessionEnding(30 * 60 * 1000);
  customer.mockResolvedValue(detail({ support_session: session }));
  api.activeSupportSession.mockResolvedValue({ session });
  api.endSupportSession.mockResolvedValue({ session_id: session.session_id, tenant_id: TENANT_ID, ended_at: new Date().toISOString() });
  renderPage(`/admin/customers/${TENANT_ID}/data`);

  const skuSection = await screen.findByRole("region", { name: "SKUs" });
  expect(await within(skuSection).findByText("KR-001")).toBeInTheDocument();

  api.activeSupportSession.mockResolvedValue({ session: null });
  await userEvent.click(screen.getByRole("button", { name: "End session" }));

  expect(api.endSupportSession).toHaveBeenCalledWith(session.session_id);
  expect(await screen.findByText("Support session ended")).toHaveAttribute("role", "status");
  expect(await within(screen.getByRole("region", { name: "SKUs" })).findByText("Open a support session to see this.")).toBeInTheDocument();
});
