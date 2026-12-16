import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth";

const team = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn() }));
const invites = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), revoke: vi.fn() }));
vi.mock("@/api/team", () => ({ teamApi: team }));
vi.mock("@/api/onboarding", () => ({ invitesApi: invites }));
import { TeamPanel } from "./TeamPanel";

const member = (id: string, full_name: string, role: string, is_active = true) => ({
  id, full_name, role, is_active, email: `${id}@test.dev`,
  last_login_at: null, created_at: "2026-12-01T00:00:00Z",
});
const members = [
  member("me", "Mira Owner", "owner"),
  member("o2", "Omar Owner", "owner"),
  member("a", "Asha Analyst", "analyst"),
  member("v", "Vik Viewer", "viewer", false),
];

const renderPanel = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <TeamPanel />
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ userId: "me", role: "owner" });
  team.list.mockResolvedValue({ members });
  team.update.mockImplementation(async (id: string, change: object) => ({
    ...members.find((m) => m.id === id), ...change,
  }));
  invites.list.mockResolvedValue({
    invites: [{ id: "i1", email: "new@test.dev", role: "analyst", status: "pending",
      invited_by: "me", expires_at: "2026-12-22T00:00:00Z", created_at: "2026-12-15T00:00:00Z" }],
    seats_used: 4, seats_total: 10,
  });
});

it("lists members with their role and whether they have access", async () => {
  renderPanel();
  expect(await screen.findByText("Asha Analyst")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Role for Asha Analyst" })).toHaveValue("analyst");
  const vik = screen.getByRole("row", { name: /Vik Viewer/ });
  expect(within(vik).getByText("Deactivated")).toBeInTheDocument();
  expect(within(vik).getByRole("button", { name: "Reactivate Vik Viewer" })).toBeInTheDocument();
});

it("changes a member's role and reloads the list", async () => {
  renderPanel();
  const select = await screen.findByRole("combobox", { name: "Role for Asha Analyst" });
  const calls = team.list.mock.calls.length;
  fireEvent.change(select, { target: { value: "viewer" } });
  await waitFor(() => expect(team.update).toHaveBeenCalledWith("a", { role: "viewer" }));
  await waitFor(() => expect(team.list.mock.calls.length).toBeGreaterThan(calls));
});

it("gives the signed-in member no controls over their own row", async () => {
  renderPanel();
  const me = await screen.findByRole("row", { name: /Mira Owner/ });
  expect(within(me).getByText("You")).toBeInTheDocument();
  expect(within(me).queryByRole("combobox")).not.toBeInTheDocument();
  expect(within(me).queryByRole("button")).not.toBeInTheDocument();
});

// Deferred minor (15 Dec): granting or removing the owner role applied on the
// dropdown change, while the smaller step of deactivating asked first.
it("asks before making someone an owner", async () => {
  renderPanel();
  const select = await screen.findByRole("combobox", { name: "Role for Asha Analyst" });
  fireEvent.change(select, { target: { value: "owner" } });
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Make Asha Analyst an owner?")).toBeInTheDocument();
  expect(team.update).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole("button", { name: "Make owner" }));
  await waitFor(() => expect(team.update).toHaveBeenCalledWith("a", { role: "owner" }));
});

it("asks before removing an owner role, and cancelling changes nothing", async () => {
  renderPanel();
  const select = await screen.findByRole("combobox", { name: "Role for Omar Owner" });
  fireEvent.change(select, { target: { value: "admin" } });
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Remove Omar Owner's owner role?")).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(team.update).not.toHaveBeenCalled();
  expect(select).toHaveValue("owner");
});

it("asks before deactivating, then removes access", async () => {
  renderPanel();
  await userEvent.click(await screen.findByRole("button", { name: "Deactivate Asha Analyst" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/lose access within two minutes/i)).toBeInTheDocument();
  expect(within(dialog).queryByText(/straight away/i)).not.toBeInTheDocument();
  expect(team.update).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole("button", { name: "Deactivate" }));
  await waitFor(() => expect(team.update).toHaveBeenCalledWith("a", { is_active: false }));
});

it("shows the server's reason when a change is refused", async () => {
  team.update.mockRejectedValue({
    response: { data: { detail: "A workspace needs at least one active owner." } },
  });
  renderPanel();
  fireEvent.change(await screen.findByRole("combobox", { name: "Role for Omar Owner" }), {
    target: { value: "admin" },
  });
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Change role" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A workspace needs at least one active owner.",
  );
});

it("does not let an admin change owners or grant the owner role", async () => {
  useAuthStore.setState({ userId: "a", role: "admin" });
  renderPanel();
  const omar = await screen.findByRole("row", { name: /Omar Owner/ });
  expect(within(omar).queryByRole("combobox")).not.toBeInTheDocument();
  expect(within(omar).queryByRole("button")).not.toBeInTheDocument();
  const vik = screen.getByRole("combobox", { name: "Role for Vik Viewer" });
  expect(within(vik).queryByRole("option", { name: "Owner" })).not.toBeInTheDocument();
});

it("lists pending invites with a revoke action", async () => {
  renderPanel();
  expect(await screen.findByText("new@test.dev")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Revoke invite for new@test.dev" }));
  await waitFor(() => expect(invites.revoke).toHaveBeenCalledWith("i1"));
});

it("offers a retry when members fail to load", async () => {
  team.list.mockRejectedValue(new Error("down"));
  renderPanel();
  expect(await screen.findByRole("button", { name: "Retry team" })).toBeInTheDocument();
});
