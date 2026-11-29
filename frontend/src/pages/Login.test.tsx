import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LoginPage } from "@/pages/Login";
import { useAuthStore } from "@/stores/auth";

const loginSource = readFileSync("src/pages/Login.tsx", "utf8");

describe("authentication accessibility", () => {
  it("honors the user's reduced-motion preference", () => {
    expect(loginSource).toContain("useReducedMotion");
  });

  it("uses theme-aware surfaces for the gateway and form card", () => {
    expect(loginSource).toContain('className="min-h-screen bg-canvas');
    expect(loginSource).toContain("border border-line-strong bg-surface");
  });
});

const renderLogin = () => render(
  <MemoryRouter initialEntries={["/login"]}>
    <Routes><Route path="/login" element={<LoginPage />} /><Route path="/workspace" element={<h1>Workspace dashboard</h1>} /></Routes>
  </MemoryRouter>,
);

describe("invitation-only sign in", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    useAuthStore.setState({ isAuthenticated: false, ready: true });
    window.history.replaceState({}, "", "/login");
  });
  it("submits credentials and opens the workspace", async () => {
    const login = vi.fn().mockResolvedValue({});
    useAuthStore.setState({ login });
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText(/^workspace$/i), "test-workspace");
    await user.type(screen.getByLabelText(/^email$/i), "test@example.com");
    await user.type(screen.getByLabelText(/^password$/i), "Sup3rSecret!");
    await user.click(screen.getByRole("button", { name: /^sign in/i }));
    await waitFor(() => expect(login).toHaveBeenCalledWith({ tenant_slug: "test-workspace", email: "test@example.com", password: "Sup3rSecret!" }));
    expect(await screen.findByRole("heading", { name: /workspace dashboard/i })).toBeInTheDocument();
  });
  it("shows credential errors and keeps password-manager support", async () => {
    useAuthStore.setState({ login: vi.fn().mockRejectedValue({ response: { data: { detail: "Invalid email or password" } } }) });
    const user = userEvent.setup();
    renderLogin();
    expect(screen.getByLabelText(/^password$/i)).toHaveAttribute("autocomplete", "current-password");
    await user.type(screen.getByLabelText(/^workspace$/i), "test-workspace");
    await user.type(screen.getByLabelText(/^email$/i), "test@example.com");
    await user.type(screen.getByLabelText(/^password$/i), "wrong");
    await user.click(screen.getByRole("button", { name: /^sign in/i }));
    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();
  });
  it("sends an existing session directly to its workspace", async () => {
    useAuthStore.setState({ isAuthenticated: true });
    renderLogin();
    expect(await screen.findByRole("heading", { name: /workspace dashboard/i })).toBeInTheDocument();
  });
});

describe("a way in for everyone who reaches sign-in", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    useAuthStore.setState({ isAuthenticated: false, ready: true });
  });

  it("offers invitees and prospects their next step", () => {
    renderLogin();
    expect(screen.getByText("Got an invitation? Open the link in your invite email to set your password.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request access" })).toHaveAttribute("href", "/request-access");
    expect(screen.queryByRole("button", { name: /create account/i })).not.toBeInTheDocument();
  });

  it("explains what the workspace field wants", () => {
    renderLogin();
    expect(screen.getByText("The short name in your invite, like atelier-kora.")).toBeInTheDocument();
  });

  it("picks up where the invite left off", () => {
    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/login", state: { email: "jane@atelier.example.com", tenantSlug: "atelier-kora", workspaceName: "Atelier Kora" } }]}
      >
        <Routes><Route path="/login" element={<LoginPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("You've joined Atelier Kora. Sign in with the password you just set.");
    expect(screen.getByLabelText(/^workspace$/i)).toHaveValue("atelier-kora");
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("jane@atelier.example.com");
    expect(screen.getByLabelText(/^password$/i)).toHaveFocus();
  });

  it("remembers the last workspace used on this device", async () => {
    window.localStorage.setItem("sanket.lastWorkspace", "saved-workspace");
    useAuthStore.setState({ login: vi.fn().mockResolvedValue({}) });
    const user = userEvent.setup();
    renderLogin();
    const workspace = screen.getByLabelText(/^workspace$/i);
    expect(workspace).toHaveValue("saved-workspace");
    await user.clear(workspace);
    await user.type(workspace, "atelier-kora");
    await user.type(screen.getByLabelText(/^email$/i), "jane@atelier.example.com");
    await user.type(screen.getByLabelText(/^password$/i), "Sup3rSecret!");
    await user.click(screen.getByRole("button", { name: /^sign in/i }));
    await waitFor(() => expect(window.localStorage.getItem("sanket.lastWorkspace")).toBe("atelier-kora"));
  });
});
