import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("@/stores/auth", () => ({ useAuthStore: (select: (s: object) => unknown) => select({ logout: vi.fn() }) }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      notifications: vi.fn().mockResolvedValue({ items: [], attention: 0, observed_at: "2026-12-18T14:05:00Z" }),
      search: vi.fn().mockResolvedValue({ results: [] }),
    },
  };
});

import { AdminPrincipalContext } from "./principal";
import { ADMIN_CONSOLE_MARKER, AdminShell } from "./AdminShell";
import { AdminHomePage } from "@/pages/admin/AdminHome";

const operator = { user_id: "u", email: "ops@sanket.test", full_name: "Ops Person", role: "support" as const,
  permissions: ["platform:read", "support:open"], mfa_required: false, mfa_satisfied: true,
  environment: "staging", git_sha: null };

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/admin"]}>
      <AdminPrincipalContext.Provider value={operator}>
        <Routes>
          <Route path="/admin" element={<AdminShell />}><Route index element={<AdminHomePage />} /></Route>
        </Routes>
      </AdminPrincipalContext.Provider>
    </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("always shows the internal marker, the environment and who is signed in", () => {
  const { container } = renderShell();
  expect(screen.getByText("INTERNAL · PLATFORM CONSOLE")).toBeInTheDocument();
  expect(screen.getByText("Staging")).toBeInTheDocument();
  expect(screen.getByText("Ops Person")).toBeInTheDocument();
  expect(screen.getAllByText("Support").length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(container.querySelector(`[data-console="${ADMIN_CONSOLE_MARKER}"]`)).not.toBeNull();
});

it("marks the current page in the navigation", () => {
  renderShell();
  expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Security" })).not.toHaveAttribute("aria-current");
});

it("explains in plain words what the operator's role can do", () => {
  renderShell();
  expect(screen.getByText("See every customer's directory, counts and health")).toBeInTheDocument();
  expect(screen.queryByText("Archive and unarchive workspaces")).not.toBeInTheDocument();
});

it("lists the five console pages in the nav", () => {
  renderShell();
  const names = ["Overview", "Customers", "System health", "Audit log", "Security"];
  const links = names.map((name) => screen.getByRole("link", { name }));
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/admin", "/admin/customers", "/admin/health", "/admin/audit", "/admin/security",
  ]);
  for (let i = 1; i < links.length; i += 1) {
    expect(links[i - 1].compareDocumentPosition(links[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

it("puts search and notifications in the top bar", async () => {
  renderShell();
  expect(screen.getByRole("searchbox", { name: "Search customers and people" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Notifications (0)" })).toBeInTheDocument();
});
