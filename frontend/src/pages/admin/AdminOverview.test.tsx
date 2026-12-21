import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Overview } from "@/api/admin";

const { overview } = vi.hoisted(() => ({ overview: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, overview } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { AdminOverviewPage } from "./AdminOverview";

const days = Array.from({ length: 30 }, (_, i) => ({
  day: new Date(Date.UTC(2026, 10, 19) + i * 86_400_000).toISOString().slice(0, 10),
  count: i === 29 ? 2 : i === 10 ? 1 : 0,
}));

function data(overrides: Partial<Overview> = {}): Overview {
  return {
    observed_at: "2026-12-18T14:05:00Z",
    customers: { total: 14, active: 12, on_trial: 3, suspended: 1, archived: 1 },
    not_counted: { internal: 2, sandbox: 1 },
    signups_30d: days,
    trials_ending_7d: [
      { tenant_id: "t-1", display_name: "Acme Apparel", slug: "acme", due_at: "2026-12-20T00:00:00Z" },
      { tenant_id: "t-2", display_name: "Kora", slug: "kora", due_at: "2026-12-21T00:00:00Z" },
      { tenant_id: "t-3", display_name: "Lumen", slug: "lumen", due_at: "2026-12-22T00:00:00Z" },
    ],
    past_due: [],
    mrr: { amount_cents: 10000000, currency: "INR", subscriptions_counted: 4 },
    manual_contracts: [],
    cancellations_this_month: 0,
    activity: { last_7d: 9, last_30d: 11, dormant: 2, never: 3 },
    forecast_runs_today: { forecast: 4, hybrid: 1 },
    failed_runs_24h: 2,
    jobs: { pending: 3, stale: 0 },
    jobs_truncated: false,
    models: { promoted: 5, native: 6, none: 3 },
    integrations_in_error: [
      { tenant_id: "t-1", display_name: "Acme Apparel", provider: "shopify", error_code: "auth_expired", since: "2026-12-17T08:00:00Z" },
      { tenant_id: "t-2", display_name: "Kora", provider: "tally", error_code: null, since: null },
    ],
    integrations_in_error_total: 2,
    health_strip: [
      { key: "database", name: "Database", status: "ok" },
      { key: "redis", name: "Queues", status: "not_configured" },
      { key: "ml", name: "Forecasting service", status: "down" },
    ],
    platform_events: [
      {
        id: 7, occurred_at: "2026-12-18T13:00:00Z", actor_user_id: "u", actor_email: "ops@sanket.test",
        actor_role: "admin", action: "platform.tenant.view", target_type: "tenant", target_id: "t-1",
        tenant_id: "t-1", outcome: "success", detail: null, ip_address: null, user_agent: null, request_id: null,
      },
    ],
    customer_actions: [
      { tenant_id: "t-1", display_name: "Acme Apparel", action: "import.confirmed", entity_type: "import", occurred_at: "2026-12-18T12:00:00Z" },
    ],
    ...overrides,
  };
}

const singular: Partial<Overview> = {
  customers: { total: 1, active: 1, on_trial: 1, suspended: 0, archived: 0 },
  not_counted: { internal: 0, sandbox: 1 },
  signups_30d: days.map((d, i) => ({ ...d, count: i === 0 ? 1 : 0 })),
  trials_ending_7d: [{ tenant_id: "t-1", display_name: "Acme Apparel", slug: "acme", due_at: "2026-12-20T00:00:00Z" }],
  forecast_runs_today: { forecast: 1, hybrid: 0 },
  failed_runs_24h: 1,
  jobs: { pending: 1, stale: 1 },
  models: { promoted: 1, native: 1, none: 1 },
  integrations_in_error: [{ tenant_id: "t-1", display_name: "Acme Apparel", provider: "shopify", error_code: null, since: null }],
  integrations_in_error_total: 1,
  activity: { last_7d: 1, last_30d: 1, dormant: 1, never: 1 },
};

const axiosError = (status: number, body: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data: body } });

// A block body: a function returned from beforeEach is run as a teardown, and the mock is a function.
beforeEach(() => {
  overview.mockReset();
});

it("leads with sentences, singular and plural", async () => {
  overview.mockResolvedValue(data());
  const { unmount } = renderAdmin(<AdminOverviewPage />);
  expect(await screen.findByText("12 customers are active. 3 trials end this week.")).toBeInTheDocument();
  expect(screen.getByText("Not counted: 2 internal, 1 sandbox")).toBeInTheDocument();
  expect(screen.getByText("3 new workspaces in the last 30 days (UTC).")).toBeInTheDocument();
  expect(screen.getByText("Monthly revenue from priced plans the team switched on: ₹1,00,000.")).toBeInTheDocument();
  expect(screen.getByText("5 forecasts ran today (UTC). 2 failed in the last 24 hours.")).toBeInTheDocument();
  expect(screen.getByText("3 jobs waiting, 0 stuck.")).toBeInTheDocument();
  expect(
    screen.getByText("5 use a promoted model, 6 use native Chronos\u20112, 3 have no forecast yet."),
  ).toBeInTheDocument();
  expect(screen.getByText("2 integrations are in error.")).toBeInTheDocument();
  expect(
    screen.getByText("9 customers signed in this week. 2 have gone quiet for over 30 days. 3 never signed in."),
  ).toBeInTheDocument();
  expect(screen.getByText("As of 14:05 UTC")).toBeInTheDocument();
  unmount();

  overview.mockResolvedValue(data(singular));
  renderAdmin(<AdminOverviewPage />);
  expect(await screen.findByText("1 customer is active. 1 trial ends this week.")).toBeInTheDocument();
  expect(screen.getByText("Not counted: 1 sandbox")).toBeInTheDocument();
  expect(screen.getByText("1 new workspace in the last 30 days (UTC).")).toBeInTheDocument();
  expect(screen.getByText("1 forecast ran today (UTC). 1 failed in the last 24 hours.")).toBeInTheDocument();
  expect(screen.getByText("1 job waiting, 1 stuck.")).toBeInTheDocument();
  expect(
    screen.getByText("1 uses a promoted model, 1 uses native Chronos\u20112, 1 has no forecast yet."),
  ).toBeInTheDocument();
  expect(screen.getByText("1 integration is in error.")).toBeInTheDocument();
  expect(
    screen.getByText("1 customer signed in this week. 1 has gone quiet for over 30 days. 1 never signed in."),
  ).toBeInTheDocument();
});

it("leaves out what is zero", async () => {
  overview.mockResolvedValue(
    data({
      customers: { total: 4, active: 4, on_trial: 0, suspended: 0, archived: 0 },
      trials_ending_7d: [],
      not_counted: { internal: 0, sandbox: 0 },
      integrations_in_error: [],
      integrations_in_error_total: 0,
    }),
  );
  renderAdmin(<AdminOverviewPage />);
  expect(await screen.findByText("4 customers are active.")).toBeInTheDocument();
  expect(screen.queryByText(/Not counted/)).not.toBeInTheDocument();
  expect(screen.getByText("No integration is in error.")).toBeInTheDocument();
});

it("says 'at least' when jobs are truncated", async () => {
  overview.mockResolvedValue(data({ jobs_truncated: true }));
  renderAdmin(<AdminOverviewPage />);
  expect(
    await screen.findByText("At least 5 forecasts ran today (UTC). At least 2 failed in the last 24 hours."),
  ).toBeInTheDocument();
  expect(screen.getByText("At least 3 jobs waiting, at least 0 stuck.")).toBeInTheDocument();
});

it("shows the reason when the read role is off", async () => {
  const unavailable = axiosError(503, {
    detail: "Platform reads are unavailable",
    reason: "PLATFORM_DATABASE_URL is not configured",
  });
  overview.mockImplementation(() => Promise.reject(unavailable));
  renderAdmin(<AdminOverviewPage />);
  expect(await screen.findByText("PLATFORM_DATABASE_URL is not configured")).toBeInTheDocument();
});

it("renders 30 sign-up bars with the takeaway first", async () => {
  overview.mockResolvedValue(data());
  renderAdmin(<AdminOverviewPage />);
  const takeaway = await screen.findByText("3 new workspaces in the last 30 days (UTC).");
  const chart = screen.getByRole("list", { name: "Sign-ups per day (UTC)" });
  expect(within(chart).getAllByRole("listitem")).toHaveLength(30);
  expect(within(chart).getByText("18 Dec 2026: 2 sign-ups")).toBeInTheDocument();
  expect(takeaway.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("links each health chip to System health and lists both feeds", async () => {
  overview.mockResolvedValue(data());
  renderAdmin(<AdminOverviewPage />);
  const chip = await screen.findByRole("link", { name: "Forecasting service: Down" });
  expect(chip).toHaveAttribute("href", "/admin/health");
  expect(screen.getByRole("link", { name: "Queues: Not set up" })).toBeInTheDocument();
  const events = screen.getByRole("region", { name: "Platform events" });
  expect(within(events).getByText("ops@sanket.test")).toBeInTheDocument();
  expect(within(events).getByText("platform.tenant.view")).toBeInTheDocument();
  const actions = screen.getByRole("region", { name: "Customer actions" });
  expect(within(actions).getByText("Acme Apparel")).toBeInTheDocument();
  expect(within(actions).getByText("import.confirmed")).toBeInTheDocument();
});
