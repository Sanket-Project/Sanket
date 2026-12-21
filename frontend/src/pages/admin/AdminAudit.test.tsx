import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import type { PlatformAuditPage, PlatformEvent } from "@/api/admin";

const { audit } = vi.hoisted(() => ({ audit: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, audit } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { AdminAuditPage } from "./AdminAudit";

const TENANT = "11111111-1111-4111-8111-111111111111";

function event(overrides: Partial<PlatformEvent> = {}): PlatformEvent {
  return {
    id: 7,
    occurred_at: "2026-12-21T09:30:00Z",
    actor_user_id: "00000000-0000-4000-8000-000000000001",
    actor_email: "operator@sanket.example",
    actor_role: "admin",
    action: "platform.support_session.open",
    target_type: "tenant",
    target_id: TENANT,
    tenant_id: TENANT,
    outcome: "success",
    detail: { reason: "Customer reported missing SKUs", duration_minutes: 60 },
    ip_address: "10.0.0.5",
    user_agent: "Mozilla/5.0",
    request_id: "req-123",
    ...overrides,
  };
}

function page(items: PlatformEvent[], overrides: Partial<PlatformAuditPage> = {}): PlatformAuditPage {
  return { items, total: items.length, page: 1, page_size: 25, observed_at: "2026-12-21T10:00:00Z", ...overrides };
}

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="Location">{location.pathname + location.search}</output>;
}

function renderPage(route = "/admin/audit") {
  return renderAdmin(
    <Routes>
      <Route
        path="audit"
        element={
          <>
            <AdminAuditPage />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  audit.mockReset();
  audit.mockResolvedValue(
    page([event(), event({ id: 8, action: "platform.tenant.view", outcome: "denied", actor_role: "support", detail: null })]),
  );
});

it("lists events with actor, action, target, workspace and outcome", async () => {
  renderPage();
  const table = await screen.findByRole("region", { name: "Audit log table" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getByText("21 Dec 2026, 09:30 UTC")).toBeInTheDocument();
  expect(within(rows[0]).getByText("operator@sanket.example")).toBeInTheDocument();
  expect(within(rows[0]).getByText("Admin")).toBeInTheDocument();
  expect(within(rows[0]).getByText("platform.support_session.open")).toBeInTheDocument();
  expect(within(rows[0]).getByText("Success")).toBeInTheDocument();
  expect(within(rows[0]).getByRole("link", { name: /11111111/ })).toHaveAttribute("href", `/admin/customers/${TENANT}`);
  expect(within(rows[1]).getByText("Denied")).toBeInTheDocument();
  expect(screen.getByText("As of 10:00 UTC")).toBeInTheDocument();
});

it("keeps details behind a disclosure", async () => {
  renderPage();
  const table = await screen.findByRole("region", { name: "Audit log table" });
  const firstRow = within(table).getAllByRole("row")[1];
  const disclosure = within(firstRow).getByRole("button", { name: "Details" });
  expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(disclosure);
  expect(disclosure).toHaveAttribute("aria-expanded", "true");
  expect(within(firstRow).getByText(/"duration_minutes": 60/)).toBeInTheDocument();
  expect(within(firstRow).getByText("Request req-123 · from 10.0.0.5")).toBeInTheDocument();
});

it("filters the audit log by outcome and keeps it in the URL", async () => {
  renderPage();
  await screen.findByRole("region", { name: "Audit log table" });
  await userEvent.click(screen.getByRole("combobox", { name: "Outcome" }));
  await userEvent.click(screen.getByRole("option", { name: "Denied" }));
  expect(screen.getByLabelText("Location")).toHaveTextContent("/admin/audit?outcome=denied");
  await vi.waitFor(() => expect(audit).toHaveBeenLastCalledWith({ outcome: "denied" }, expect.anything()));
});

it("reads from and to as whole UTC days and the workspace from the URL", async () => {
  renderPage(`/admin/audit?from=2026-12-01&to=2026-12-02&tenant=${TENANT}&page=2`);
  await screen.findByRole("region", { name: "Audit log table" });
  expect(audit).toHaveBeenLastCalledWith(
    { from: "2026-12-01T00:00:00Z", to: "2026-12-03T00:00:00Z", tenant: TENANT, page: 2 },
    expect.anything(),
  );
  expect(screen.getByText(`Workspace ${TENANT}`)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Show every workspace" }));
  expect(screen.getByLabelText("Location")).not.toHaveTextContent("tenant=");
});

it("ignores URL values the API would refuse", async () => {
  renderPage("/admin/audit?outcome=maybe&tenant=not-a-uuid&from=yesterday&page=-1");
  await screen.findByRole("region", { name: "Audit log table" });
  expect(audit).toHaveBeenLastCalledWith({}, expect.anything());
});

it("says when nothing matches", async () => {
  audit.mockResolvedValue(page([]));
  renderPage("/admin/audit?outcome=failure");
  expect(await screen.findByText("No events match these filters.")).toBeInTheDocument();
});
