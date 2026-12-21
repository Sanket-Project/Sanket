import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { TenantAuditItem } from "@/api/admin";

const { customerAudit, auditEntry } = vi.hoisted(() => ({ customerAudit: vi.fn(), auditEntry: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customerAudit, auditEntry } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { ActivityTab } from "./ActivityTab";
import { TENANT_ID } from "./fixtures";
import { activeSession, withSupport } from "./supportTestUtils";

function item(overrides: Partial<TenantAuditItem> = {}): TenantAuditItem {
  return {
    audit_id: 41,
    action: "sku.updated",
    entity_type: "sku",
    entity_id: "KR-001",
    user_email: "owner@acme.example",
    occurred_at: "2026-12-18T09:15:00Z",
    has_values: true,
    ...overrides,
  };
}

beforeEach(() => {
  customerAudit.mockReset();
  auditEntry.mockReset();
  customerAudit.mockResolvedValue({
    items: [item(), item({ audit_id: 42, action: "user.signed_in", entity_type: "user", entity_id: null, has_values: false })],
    total: 2,
    page: 1,
    page_size: 25,
  });
  auditEntry.mockResolvedValue({
    ...item(),
    old_value: { price: 1200 },
    new_value: { price: 1350 },
    request_id: "req-1",
  });
});

it("lists audit entries with action, entity, user and time", async () => {
  renderAdmin(withSupport(<ActivityTab tenantId={TENANT_ID} />));
  const table = await screen.findByRole("region", { name: "Activity & audit" });
  expect(within(table).getByText("sku.updated")).toBeInTheDocument();
  expect(within(table).getByText("Sku KR-001")).toBeInTheDocument();
  expect(within(table).getAllByText("owner@acme.example")).toHaveLength(2);
  expect(within(table).getAllByText("18 Dec 2026, 09:15 UTC")).toHaveLength(2);
  expect(within(table).getAllByRole("button", { name: "Show values" })).toHaveLength(1);
});

it("filters by action", async () => {
  renderAdmin(withSupport(<ActivityTab tenantId={TENANT_ID} />));
  await screen.findByRole("region", { name: "Activity & audit" });
  await userEvent.type(screen.getByRole("searchbox", { name: "Filter by action" }), "import");
  await act(() => new Promise((resolve) => setTimeout(resolve, 250))); // the 200 ms debounce
  expect(customerAudit).toHaveBeenLastCalledWith(TENANT_ID, { action: "import", page: 1, page_size: 25 }, expect.anything());
  expect(await screen.findByText("sku.updated")).toBeInTheDocument();
});

it("shows old and new values inside a session", async () => {
  renderAdmin(withSupport(<ActivityTab tenantId={TENANT_ID} />, { session: activeSession }));
  await userEvent.click(await screen.findByRole("button", { name: "Show values" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/"price": 1200/)).toBeInTheDocument();
  expect(within(dialog).getByText(/"price": 1350/)).toBeInTheDocument();
  expect(auditEntry).toHaveBeenCalledWith(TENANT_ID, 41, expect.anything());
});

it("asks for a session before showing values", async () => {
  const showForm = vi.fn();
  renderAdmin(withSupport(<ActivityTab tenantId={TENANT_ID} />, { session: null, showForm }));
  await userEvent.click(await screen.findByRole("button", { name: "Show values" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Open a support session to see this.")).toBeInTheDocument();
  expect(auditEntry).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole("button", { name: "Open a support session" }));
  expect(showForm).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("shows None yet when nothing has been recorded", async () => {
  customerAudit.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
  renderAdmin(withSupport(<ActivityTab tenantId={TENANT_ID} />));
  const region = await screen.findByRole("region", { name: "Activity & audit" });
  expect(within(region).getByText("None yet")).toBeInTheDocument();
});
