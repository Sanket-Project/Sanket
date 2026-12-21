import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, expect, it, vi } from "vitest";

const { me } = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock("@/api/admin", () => ({ adminApi: { me }, adminKeys: { me: ["admin", "me"] } }));

import { useAuthStore } from "@/stores/auth";
import { AdminRoute } from "./AdminRoute";
import { useAdminPrincipal } from "./principal";

const operator = { user_id: "u", email: "ops@sanket.test", full_name: "Ops Person", role: "admin",
  permissions: ["platform:read"], mfa_required: false, mfa_satisfied: true, environment: "development", git_sha: null };

function Inside() {
  return <p>console for {useAdminPrincipal().full_name}</p>;
}

function renderAt(path = "/admin") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/login" element={<p>login page</p>} />
          <Route path="/admin/security" element={<AdminRoute><p>security page</p></AdminRoute>} />
          <Route path="/admin" element={<AdminRoute><Inside /></AdminRoute>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function httpError(status: number) {
  return new AxiosError("x", "ERR", undefined, undefined,
    { status, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: {} });
}

beforeEach(() => {
  me.mockReset();
  useAuthStore.setState({ ready: true, isAuthenticated: true });
});

it("sends a signed-out visitor to the console sign-in", () => {
  useAuthStore.setState({ ready: true, isAuthenticated: false });
  renderAt();
  expect(screen.getByText("login page")).toBeInTheDocument();
});

it("shows the standard 404 to anyone the server does not recognise as an operator", async () => {
  me.mockRejectedValue(httpError(404));
  renderAt();
  expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
});

it("renders the console for an operator", async () => {
  me.mockResolvedValue(operator);
  renderAt();
  expect(await screen.findByText("console for Ops Person")).toBeInTheDocument();
});

it("routes an operator without a second factor to security", async () => {
  me.mockResolvedValue({ ...operator, mfa_required: true, mfa_satisfied: false });
  renderAt();
  expect(await screen.findByText("security page")).toBeInTheDocument();
});

it("offers a retry when the access check fails for another reason", async () => {
  me.mockRejectedValueOnce(httpError(500)).mockResolvedValue(operator);
  renderAt();
  await userEvent.click(await screen.findByRole("button", { name: "Retry access check" }));
  expect(await screen.findByText("console for Ops Person")).toBeInTheDocument();
});
