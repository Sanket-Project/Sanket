import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ invitePreview: vi.fn(), acceptInvite: vi.fn() }));
vi.mock("@/api/auth", () => ({ authApi: api }));
import { AcceptInvitePage } from "./AcceptInvite";
import { useAuthStore } from "@/stores/auth";

const TOKEN = "tok_1234567890abcdefghij";
const PREVIEW = {
  workspace_name: "Atelier Kora",
  industry: "fashion",
  industry_label: "Apparel & Fashion",
  role: "analyst",
  email: "jane@atelier.example.com",
  invited_by_name: "Priya Shah",
  expires_at: "2026-12-05T10:00:00Z",
};

const LoginProbe = () => {
  const location = useLocation();
  return <pre data-testid="login-state">{JSON.stringify(location.state)}</pre>;
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/accept-invite?token=${TOKEN}`]}>
        <Routes>
          <Route path="/accept-invite" element={<AcceptInvitePage />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: false, ready: true });
});

it("shows who is inviting whom to what before asking for a password", async () => {
  api.invitePreview.mockResolvedValue(PREVIEW);
  renderPage();
  expect(await screen.findByRole("heading", { name: "Join Atelier Kora" })).toBeInTheDocument();
  expect(screen.getByText("Apparel & Fashion · you'll join as Analyst")).toBeInTheDocument();
  expect(screen.getByText("Invited by Priya Shah")).toBeInTheDocument();
  expect(screen.getByText("jane@atelier.example.com")).toBeInTheDocument();
  expect(screen.getByText(/this invite expires on/i)).toBeInTheDocument();
  expect(api.invitePreview).toHaveBeenCalledWith(TOKEN);
});

it("joins and hands the sign-in page everything it needs", async () => {
  api.invitePreview.mockResolvedValue(PREVIEW);
  api.acceptInvite.mockResolvedValue({ email: "jane@atelier.example.com", tenant_slug: "atelier-kora" });
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("heading", { name: "Join Atelier Kora" });
  await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
  await user.type(screen.getByLabelText(/^password$/i), "An0therSecret!");
  await user.type(screen.getByLabelText(/confirm password/i), "An0therSecret!");
  await user.click(screen.getByRole("button", { name: "Join workspace" }));
  await waitFor(() => expect(api.acceptInvite).toHaveBeenCalledWith({ token: TOKEN, name: "Jane Doe", password: "An0therSecret!" }));
  expect(JSON.parse((await screen.findByTestId("login-state")).textContent ?? "null")).toEqual({
    email: "jane@atelier.example.com",
    tenantSlug: "atelier-kora",
    workspaceName: "Atelier Kora",
  });
});

it("says plainly when a link is no good", async () => {
  api.invitePreview.mockRejectedValue({ response: { status: 404, data: { detail: "Invite not found" } } });
  renderPage();
  expect(await screen.findByText("This invite link isn't valid any more. It may have been used already or have expired. Ask your admin to send a new one.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
});

it("tells a network that guessed too often how long to wait", async () => {
  api.invitePreview.mockRejectedValue({ response: { status: 429, headers: { "retry-after": "600" }, data: { detail: "Too many attempts. Try again later." } } });
  renderPage();
  expect(await screen.findByText("Too many attempts from this network. Try again in 10 minutes.")).toBeInTheDocument();
});

it("offers a retry when the check itself fails", async () => {
  api.invitePreview.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValue(PREVIEW);
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { name: "Join Atelier Kora" })).toBeInTheDocument();
});

it("treats a link used meanwhile like any other bad link", async () => {
  api.invitePreview.mockResolvedValue(PREVIEW);
  api.acceptInvite.mockRejectedValue({ response: { status: 404, data: { detail: "Invite not found" } } });
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("heading", { name: "Join Atelier Kora" });
  await user.type(screen.getByLabelText(/full name/i), "Jane Doe");
  await user.type(screen.getByLabelText(/^password$/i), "An0therSecret!");
  await user.type(screen.getByLabelText(/confirm password/i), "An0therSecret!");
  await user.click(screen.getByRole("button", { name: "Join workspace" }));
  expect(await screen.findByText(/this invite link isn't valid any more/i)).toBeInTheDocument();
});
