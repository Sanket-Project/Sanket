import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), members: vi.fn(), create: vi.fn(), revoke: vi.fn() }));
vi.mock("@/api/onboarding", () => ({ invitesApi: api }));
import { TeamPanel } from "./TeamPanel";
import { useAuthStore } from "@/stores/auth";

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TeamPanel />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ role: "owner" });
  api.list.mockResolvedValue({
    invites: [
      {
        id: "i1",
        email: "pending@atelier.example.com",
        role: "viewer",
        status: "pending",
        invited_by: null,
        expires_at: "2026-12-05T00:00:00Z",
        created_at: "2026-11-28T00:00:00Z",
      },
    ],
    seats_used: 2,
    seats_total: 5,
  });
  api.members.mockResolvedValue({
    members: [
      {
        id: "u1",
        full_name: "Priya Shah",
        email: "priya@atelier.example.com",
        role: "owner",
        is_active: true,
        last_login_at: null,
      },
    ],
  });
  api.create.mockResolvedValue({
    id: "i2",
    email: "jane@atelier.example.com",
    role: "analyst",
    status: "pending",
    invited_by: "u1",
    expires_at: "2026-12-06T00:00:00Z",
    created_at: "2026-11-29T00:00:00Z",
    invite_url: "/accept-invite?token=tok",
  });
});

it("shows seats, members and pending invites", async () => {
  renderPanel();
  expect(await screen.findByText("2 of 5 seats used")).toBeInTheDocument();
  expect(screen.getByText("Priya Shah")).toBeInTheDocument();
  expect(screen.getByText("pending@atelier.example.com")).toBeInTheDocument();
});

it("invites someone and keeps the link on screen", async () => {
  const user = userEvent.setup();
  renderPanel();
  await user.type(await screen.findByLabelText("Email"), "jane@atelier.example.com");
  await user.click(screen.getByRole("button", { name: "Send invite" }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith("jane@atelier.example.com", "analyst"));
  expect(await screen.findByRole("textbox", { name: "Invite link" })).toHaveValue(
    `${window.location.origin}/accept-invite?token=tok`,
  );
});

it("lets a viewer look but not invite or revoke", async () => {
  useAuthStore.setState({ role: "viewer" });
  renderPanel();
  await screen.findByText("Priya Shah");
  expect(screen.queryByRole("button", { name: "Send invite" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /revoke/i })).not.toBeInTheDocument();
});
