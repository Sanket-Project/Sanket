import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { customerUsers } = vi.hoisted(() => ({ customerUsers: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customerUsers } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { invite, member, TENANT_ID } from "./fixtures";
import { UsersTab } from "./UsersTab";

beforeEach(() => {
  customerUsers.mockReset();
});

it("lists members and pending invites", async () => {
  customerUsers.mockResolvedValue({
    members: [member(), member({ user_id: "x", email: "old@acme.example", is_active: false, role: "viewer" })],
    pending_invites: [invite()],
  });
  renderAdmin(<UsersTab tenantId={TENANT_ID} />);
  const members = await screen.findByRole("region", { name: "Members" });
  expect(within(members).getByText("owner@acme.example")).toBeInTheDocument();
  expect(within(members).getByText("Owner")).toBeInTheDocument();
  expect(within(members).getByText("Deactivated")).toBeInTheDocument();
  const invites = screen.getByRole("region", { name: "Pending invites" });
  expect(within(invites).getByText("buyer@acme.example")).toBeInTheDocument();
  expect(within(invites).getByText("Analyst")).toBeInTheDocument();
  expect(within(invites).getByText("25 Dec 2026")).toBeInTheDocument();
});

it("shows None yet for a customer with no data", async () => {
  customerUsers.mockResolvedValue({
    members: [member({ full_name: null, last_login_at: null })],
    pending_invites: [],
  });
  renderAdmin(<UsersTab tenantId={TENANT_ID} />);
  const members = await screen.findByRole("region", { name: "Members" });
  expect(within(members).getAllByText("None yet")).toHaveLength(2);
  expect(within(screen.getByRole("region", { name: "Pending invites" })).getByText("None yet")).toBeInTheDocument();
});

it("says None yet when the workspace has no members", async () => {
  customerUsers.mockResolvedValue({ members: [], pending_invites: [] });
  renderAdmin(<UsersTab tenantId={TENANT_ID} />);
  const members = await screen.findByRole("region", { name: "Members" });
  expect(within(members).getByText("None yet")).toBeInTheDocument();
});
