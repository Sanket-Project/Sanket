import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

const { customer, customerUsers } = vi.hoisted(() => ({ customer: vi.fn(), customerUsers: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customer, customerUsers } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { AdminCustomerPage } from "./AdminCustomer";
import { detail, member, TENANT_ID } from "./customer/fixtures";

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="Location">{location.pathname}</output>;
}

function renderPage(route = `/admin/customers/${TENANT_ID}`) {
  return renderAdmin(
    <Routes>
      <Route
        path="customers/:id/:tab?"
        element={
          <>
            <AdminCustomerPage />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  customer.mockReset();
  customerUsers.mockReset();
});

it("heads the page with the name, industry and status", async () => {
  customer.mockResolvedValue(detail());
  renderPage();
  expect(await screen.findByRole("heading", { level: 1, name: "Acme Apparel" })).toBeInTheDocument();
  expect(screen.getByText("Apparel & Fashion · Active")).toBeInTheDocument();
});

it("keeps the profile when the summary is unavailable", async () => {
  customer.mockResolvedValue(
    detail({
      summary: null,
      summary_unavailable_reason: "PLATFORM_DATABASE_URL is not configured",
      observed_at: null,
    }),
  );
  renderPage();
  expect(await screen.findByText("PLATFORM_DATABASE_URL is not configured")).toBeInTheDocument();
  expect(screen.getByText("Customer summary")).toBeInTheDocument();
  const profileList = screen.getByRole("region", { name: "Profile" });
  expect(within(profileList).getByText("acme-apparel")).toBeInTheDocument();
  expect(within(profileList).getByText("500")).toBeInTheDocument();
});

it("switches tabs through the URL", async () => {
  customer.mockResolvedValue(detail());
  customerUsers.mockResolvedValue({ members: [member()], pending_invites: [] });
  renderPage();
  await screen.findByRole("heading", { level: 1, name: "Acme Apparel" });
  expect(screen.getByLabelText("Location")).toHaveTextContent(`/admin/customers/${TENANT_ID}`);

  await userEvent.click(screen.getByRole("button", { name: "Users" }));

  expect(screen.getByLabelText("Location")).toHaveTextContent(`/admin/customers/${TENANT_ID}/users`);
  expect(await screen.findByText("owner@acme.example")).toBeInTheDocument();
});

it("opens the tab the URL names", async () => {
  customer.mockResolvedValue(detail());
  customerUsers.mockResolvedValue({ members: [member()], pending_invites: [] });
  renderPage(`/admin/customers/${TENANT_ID}/users`);
  expect(await screen.findByText("owner@acme.example")).toBeInTheDocument();
});

it("says so when the URL names a tab that does not exist", async () => {
  customer.mockResolvedValue(detail());
  renderPage(`/admin/customers/${TENANT_ID}/billing`);
  expect(await screen.findByText("There is no “billing” tab.")).toBeInTheDocument();
});

it("says the customer was not found on a 404", async () => {
  customer.mockRejectedValue(
    Object.assign(new Error("404"), { isAxiosError: true, response: { status: 404, data: { detail: "Not Found" } } }),
  );
  renderPage();
  expect(await screen.findByText("This was not found. It may have been removed.")).toBeInTheDocument();
});
