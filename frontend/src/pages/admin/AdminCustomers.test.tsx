import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CustomerList, CustomerRow } from "@/api/admin";

const { customers } = vi.hoisted(() => ({ customers: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customers } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { AdminCustomersPage } from "./AdminCustomers";

function row(overrides: Partial<CustomerRow> = {}): CustomerRow {
  return {
    tenant_id: "11111111-1111-4111-8111-111111111111",
    slug: "acme-apparel",
    display_name: "Acme Apparel",
    account_kind: "customer",
    industry: "fashion",
    status: "active",
    created_at: "2026-10-01T00:00:00Z",
    onboarding_status: "complete",
    plan_id: "growth_monthly",
    plan_name: "Growth",
    subscription_status: "active",
    period_end: "2027-01-01T00:00:00Z",
    entitled: true,
    users_active: 3,
    max_users: 10,
    active_skus: 120,
    max_skus: null,
    last_login_at: "2026-12-18T12:00:00Z",
    last_sale_at: "2026-12-16T00:00:00Z",
    last_forecast_at: null,
    model_status: "native",
    badge: { level: "yellow", label: "Needs a look", reasons: [{ code: "integration_error", text: "1 integration is in error" }] },
    integrations_in_error: 1,
    failed_jobs_24h: 0,
    stale_jobs: 0,
    ...overrides,
  };
}

function list(items: CustomerRow[], overrides: Partial<CustomerList> = {}): CustomerList {
  return {
    items, total: items.length, page: 1, page_size: 25,
    not_counted: { internal: 2, sandbox: 1 }, observed_at: "2026-12-18T14:05:00Z", ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="Location">{location.pathname + location.search}</output>;
}

function renderPage(route = "/admin/customers") {
  return renderAdmin(
    <Routes>
      <Route path="customers" element={<><AdminCustomersPage /><LocationProbe /></>} />
      <Route path="customers/:id" element={<><p>Customer page</p><LocationProbe /></>} />
    </Routes>,
    { route },
  );
}

const lastParams = () => customers.mock.calls[customers.mock.calls.length - 1][0];

beforeEach(() => {
  customers.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

it("keeps the eleven columns readable inside a local scroll region", async () => {
  customers.mockResolvedValue(list([row()]));
  renderPage("/admin/customers");
  const region = await screen.findByRole("region", { name: "Customer list" });
  expect(region).toHaveClass("overflow-x-auto");
  expect(region.firstElementChild).toHaveClass("min-w-[76rem]");
});

it("sends filters from the URL and writes changes back", async () => {
  customers.mockResolvedValue(list([row()]));
  renderPage("/admin/customers?industry=fashion&health=red&page=2&sort=name");
  expect(await screen.findByText("Acme Apparel")).toBeInTheDocument();
  expect(lastParams()).toEqual({ industry: "fashion", health: "red", page: 2, sort: "name" });

  await userEvent.click(screen.getByRole("combobox", { name: "Activity" }));
  await userEvent.click(screen.getByRole("option", { name: "Gone quiet (30+ days)" }));
  const location = () => screen.getByRole("status", { name: "Location" }).textContent ?? "";
  expect(location()).toContain("activity=dormant");
  expect(location()).not.toContain("page=2"); // a new filter starts again at page 1
  expect(lastParams()).toMatchObject({ industry: "fashion", health: "red", activity: "dormant", sort: "name" });

  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search customers" }), { target: { value: "acme" } });
  expect(location()).not.toContain("q=acme");
  await act(async () => {
    vi.advanceTimersByTime(200);
  });
  expect(location()).toContain("q=acme");
  expect(lastParams()).toMatchObject({ q: "acme", activity: "dormant" });
});

it("opens a customer from its row", async () => {
  customers.mockResolvedValue(list([row()]));
  renderPage();
  await screen.findByText("Acme Apparel");
  await userEvent.click(screen.getByText("3 / 10")); // anywhere on the row, not only the name
  expect(await screen.findByText("Customer page")).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Location" })).toHaveTextContent(
    "/admin/customers/11111111-1111-4111-8111-111111111111",
  );
});

it("opens a customer from its row with the keyboard", async () => {
  customers.mockResolvedValue(list([row()]));
  renderPage();
  const link = await screen.findByRole("link", { name: "Acme Apparel" });
  link.focus();
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByText("Customer page")).toBeInTheDocument();
});

it("shows limits as used / allowed", async () => {
  vi.setSystemTime(new Date("2026-12-18T14:10:00Z"));
  customers.mockResolvedValue(list([row()]));
  renderPage();
  const table = await screen.findByRole("table");
  expect(within(table).getByText("3 / 10")).toBeInTheDocument();
  expect(within(table).getByText("120 / no limit")).toBeInTheDocument();
  expect(within(table).getByText("acme-apparel")).toBeInTheDocument();
  expect(within(table).getByText("Apparel & Fashion")).toBeInTheDocument();
  expect(within(table).getByText("Native Chronos\u20112")).toBeInTheDocument();
  expect(within(table).getByText("1 integration is in error")).toBeInTheDocument();
  expect(within(table).getByText("2 h ago")).toBeInTheDocument();
  expect(within(table).getByText("2 days ago")).toBeInTheDocument();
  expect(screen.getByText("Not counted: 2 internal, 1 sandbox")).toBeInTheDocument();
});

it("shows the empty state", async () => {
  customers.mockResolvedValue(list([], { not_counted: { internal: 0, sandbox: 0 } }));
  renderPage("/admin/customers?status=suspended");
  expect(await screen.findByText("No customers match these filters.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByText(/Not counted/)).not.toBeInTheDocument();
});

it("ignores filter values the API would refuse", async () => {
  customers.mockResolvedValue(list([row()]));
  renderPage("/admin/customers?health=purple&page=-3&kind=other");
  await screen.findByText("Acme Apparel");
  expect(lastParams()).toEqual({});
});
