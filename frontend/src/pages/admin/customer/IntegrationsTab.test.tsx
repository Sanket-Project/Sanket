import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { customerIntegrations } = vi.hoisted(() => ({ customerIntegrations: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customerIntegrations } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { connection, TENANT_ID } from "./fixtures";
import { IntegrationsTab } from "./IntegrationsTab";

beforeEach(() => {
  customerIntegrations.mockReset();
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
