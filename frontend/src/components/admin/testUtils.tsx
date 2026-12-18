import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { AdminMe } from "@/api/admin";
import { AdminPrincipalContext } from "./principal";

export const operator: AdminMe = {
  user_id: "00000000-0000-4000-8000-000000000001",
  email: "operator@sanket.example",
  full_name: "Test Operator",
  role: "admin",
  permissions: [
    "billing:write", "data:write", "jobs:write", "platform:read", "support:open", "tenants:write", "users:write",
  ],
  mfa_required: false,
  mfa_satisfied: true,
  environment: "development",
  git_sha: null,
};

export const supportOperator: AdminMe = {
  ...operator,
  role: "support",
  permissions: ["platform:read", "support:open"],
};

/** Renders console UI inside a fresh QueryClient (no retries), a router and a signed-in operator. */
export function renderAdmin(
  ui: ReactElement,
  { route = "/admin", path = "/admin/*", me = operator }: { route?: string; path?: string; me?: AdminMe } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <AdminPrincipalContext.Provider value={me}>
          <Routes>
            <Route path={path} element={ui} />
          </Routes>
        </AdminPrincipalContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, ...result };
}
