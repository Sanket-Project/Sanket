import { cloneElement, type ReactElement } from "react";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { ApiMetrics, HealthComponent, HealthReport } from "@/api/admin";

// jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one to mount.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// A fixed plot size, so the lines draw in jsdom instead of warning about a 0 × 0 chart.
vi.mock("recharts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("recharts")>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 700, height: 300 } as object),
}));

const { health, apiMetrics } = vi.hoisted(() => ({ health: vi.fn(), apiMetrics: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, health, apiMetrics } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { AdminHealthPage } from "./AdminHealth";
import { fillGaps, takeaway } from "./apiSpeed";

function component(overrides: Partial<HealthComponent> = {}): HealthComponent {
  return {
    key: "database",
    name: "Database",
    status: "ok",
    reason: "Reachable, migrations at head, RLS enforced",
    latency_ms: 4,
    checked_at: "2026-12-21T10:00:05Z",
    ...overrides,
  };
}

function report(components: HealthComponent[]): HealthReport {
  return { overall: "ok", components, checked_at: "2026-12-21T10:00:05Z" };
}

function metrics(overrides: Partial<ApiMetrics> = {}): ApiMetrics {
  return {
    window: "1h",
    step_minutes: 1,
    points: [
      { start: "2026-12-21T09:58:00Z", requests: 100, errors_5xx_rate: 0.01, p50_ms: 40, p95_ms: 180 },
      { start: "2026-12-21T09:59:00Z", requests: 300, errors_5xx_rate: 0, p50_ms: 35, p95_ms: 212.4 },
    ],
    by_group: [],
    estimated: true,
    observed_at: "2026-12-21T10:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  health.mockReset();
  apiMetrics.mockReset();
  apiMetrics.mockResolvedValue(metrics());
});

it("leads with the overall sentence and lists every component", async () => {
  health.mockResolvedValue(
    report([
      component(),
      component({ key: "redis", name: "Redis", status: "down", reason: "Configured but did not answer", latency_ms: null }),
      component({ key: "ml", name: "ML service", status: "degraded", reason: "/ready failed", latency_ms: 1840 }),
    ]),
  );
  renderAdmin(<AdminHealthPage />);
  expect(await screen.findByText("2 parts need a look.")).toBeInTheDocument();
  const list = screen.getByRole("list", { name: "Components" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(3);
  expect(within(rows[0]).getByText("Database")).toBeInTheDocument();
  expect(within(rows[0]).getByText("Working")).toBeInTheDocument();
  expect(within(rows[0]).getByText("4 ms")).toBeInTheDocument();
  expect(within(rows[0]).getByText("Checked 10:00 UTC")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Down")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Configured but did not answer")).toBeInTheDocument();
  expect(within(rows[2]).getByText("Needs a look")).toBeInTheDocument();
  expect(within(rows[2]).getByText("1,840 ms")).toBeInTheDocument();
});

it("says everything is working when it is", async () => {
  health.mockResolvedValue(report([component()]));
  renderAdmin(<AdminHealthPage />);
  expect(await screen.findByText("Everything is working.")).toBeInTheDocument();
});

it("shows not set up with its reason", async () => {
  health.mockResolvedValue(
    report([component({ key: "smtp", name: "Email (SMTP)", status: "not_configured", reason: "SMTP host is not set", latency_ms: null })]),
  );
  renderAdmin(<AdminHealthPage />);
  const list = await screen.findByRole("list", { name: "Components" });
  expect(within(list).getByText("Not set up")).toBeInTheDocument();
  expect(within(list).getByText("SMTP host is not set")).toBeInTheDocument();
  expect(screen.getByText("Everything is working.")).toBeInTheDocument(); // not set up is not a fault
});

it("checks again on request", async () => {
  health.mockResolvedValue(report([component()]));
  renderAdmin(<AdminHealthPage />);
  await screen.findByText("Everything is working.");
  await userEvent.click(screen.getByRole("button", { name: "Check again" }));
  await vi.waitFor(() => expect(health).toHaveBeenCalledTimes(2));
});

it("leads the API chart with its takeaway and switches windows", async () => {
  health.mockResolvedValue(report([component()]));
  renderAdmin(<AdminHealthPage />);
  expect(
    await screen.findByText("In the last hour, 95 % of requests finished within 212 ms, and 0.3 % failed with a server error."),
  ).toBeInTheDocument();
  expect(screen.getByText("Estimated from latency buckets, all API instances")).toBeInTheDocument();
  expect(document.querySelectorAll(".recharts-line")).toHaveLength(2); // p95 in ms and the 5xx rate in %
  expect(apiMetrics).toHaveBeenLastCalledWith("1h", expect.anything());

  apiMetrics.mockResolvedValue(metrics({ window: "24h", step_minutes: 15, points: [] }));
  await userEvent.click(screen.getByRole("radio", { name: "24 hours" }));
  expect(apiMetrics).toHaveBeenLastCalledWith("24h", expect.anything());
  expect(await screen.findByText("No API requests were recorded in the last 24 hours.")).toBeInTheDocument();
});

it("shows the reason when API metrics are unavailable", async () => {
  health.mockResolvedValue(report([component()]));
  apiMetrics.mockRejectedValue(
    Object.assign(new Error("503"), {
      isAxiosError: true,
      response: { status: 503, data: { detail: "Platform read is unavailable", reason: "PLATFORM_DATABASE_URL is not configured" } },
    }),
  );
  renderAdmin(<AdminHealthPage />);
  expect(await screen.findByText("PLATFORM_DATABASE_URL is not configured")).toBeInTheDocument();
});

it("leaves empty steps as gaps, not zeros", () => {
  const filled = fillGaps(
    metrics({
      points: [{ start: "2026-12-21T09:57:00Z", requests: 10, errors_5xx_rate: 0.1, p50_ms: 10, p95_ms: 50 }],
      observed_at: "2026-12-21T10:00:30Z",
    }),
  );
  expect(filled).toHaveLength(61); // 09:00 to 10:00, one step a minute
  const at = (iso: string) => filled.find((p) => p.start === Date.parse(iso));
  expect(at("2026-12-21T09:57:00Z")).toMatchObject({ p95_ms: 50, error_pct: 10 });
  expect(at("2026-12-21T09:58:00Z")).toMatchObject({ p95_ms: null, error_pct: null });
});

it("does not claim requests finished within the slowest bucket's bound", () => {
  // The server caps an overflowing p95 at its last bucket bound: more than 5 % took longer.
  const slow = metrics({
    points: [
      { start: "2026-12-18T14:00:00Z", requests: 100, errors_5xx_rate: 0, p50_ms: 120, p95_ms: 5000 },
      { start: "2026-12-18T14:01:00Z", requests: 100, errors_5xx_rate: 0, p50_ms: 90, p95_ms: 300 },
    ],
  });
  expect(takeaway(slow)).toBe(
    "In the last hour, more than 5 % of requests took over 5,000 ms at some point, and 0 % failed with a server error.",
  );
});
