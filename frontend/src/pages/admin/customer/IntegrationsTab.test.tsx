import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { customerIntegrations, integrationError } = vi.hoisted(() => ({
  customerIntegrations: vi.fn(),
  integrationError: vi.fn(),
}));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customerIntegrations, integrationError } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { connection, TENANT_ID } from "./fixtures";
import { IntegrationsTab } from "./IntegrationsTab";
import { activeSession, withSupport } from "./supportTestUtils";

beforeEach(() => {
  customerIntegrations.mockReset();
  integrationError.mockReset();
});

it("explains error codes in plain words and marks missing codes", async () => {
  customerIntegrations.mockResolvedValue([
    connection(),
    connection({
      connection_id: "a",
      provider: "zoho_inventory",
      status: "error",
      error_code: "timeout",
      status_changed_at: "2026-12-17T08:00:00Z",
    }),
    connection({ connection_id: "b", provider: "tally", status: "error", error_code: null }),
  ]);
  renderAdmin(<IntegrationsTab tenantId={TENANT_ID} />);
  const table = await screen.findByRole("region", { name: "Integrations" });
  expect(within(table).getByText("timeout")).toBeInTheDocument();
  expect(within(table).getByText("The provider took too long to answer")).toBeInTheDocument();
  expect(within(table).getByText("code not recorded")).toBeInTheDocument();
  expect(within(table).getAllByText("In error")).toHaveLength(2);
  expect(within(table).getByText("17 Dec 2026, 08:00 UTC")).toBeInTheDocument();
});

it("shows None yet for a customer with no data", async () => {
  customerIntegrations.mockResolvedValue([]);
  renderAdmin(<IntegrationsTab tenantId={TENANT_ID} />);
  const region = await screen.findByRole("region", { name: "Integrations" });
  expect(within(region).getByText("None yet")).toBeInTheDocument();
});

it("reads None yet for a connection that has never synced", async () => {
  customerIntegrations.mockResolvedValue([connection({ last_sync_at: null, last_sync_status: null })]);
  renderAdmin(<IntegrationsTab tenantId={TENANT_ID} />);
  const table = await screen.findByRole("region", { name: "Integrations" });
  expect(within(table).getByText("None yet")).toBeInTheDocument();
});

it("reads the error message inside a session", async () => {
  customerIntegrations.mockResolvedValue([
    connection({ connection_id: "a", status: "error", error_code: "auth_failed", has_error_detail: true }),
    connection({ connection_id: "b" }),
  ]);
  integrationError.mockResolvedValue({
    connection_id: "a",
    provider: "shopify",
    error_code: "auth_failed",
    error_message: "401 Unauthorized: token revoked by shop owner",
    status_changed_at: "2026-12-17T08:00:00Z",
  });
  renderAdmin(withSupport(<IntegrationsTab tenantId={TENANT_ID} />, { session: activeSession }));
  const buttons = await screen.findAllByRole("button", { name: "Read the error message" });
  expect(buttons).toHaveLength(1);
  await userEvent.click(buttons[0]);
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("401 Unauthorized: token revoked by shop owner")).toBeInTheDocument();
  expect(integrationError).toHaveBeenCalledWith(TENANT_ID, "a", expect.anything());
});

it("asks for a session before reading the error message", async () => {
  customerIntegrations.mockResolvedValue([connection({ status: "error", error_code: "timeout", has_error_detail: true })]);
  renderAdmin(withSupport(<IntegrationsTab tenantId={TENANT_ID} />, { session: null }));
  await userEvent.click(await screen.findByRole("button", { name: "Read the error message" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Open a support session to see this.")).toBeInTheDocument();
  expect(integrationError).not.toHaveBeenCalled();
});
