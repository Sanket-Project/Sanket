import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { notifications } = vi.hoisted(() => ({ notifications: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, notifications } };
});

import { NotificationsBell } from "./NotificationsBell";
import { renderAdmin } from "./testUtils";

const items = [
  { id: "a", severity: "critical", title: "Database is down", href: "/admin/health", occurred_at: null },
  { id: "b", severity: "warning", title: "Acme: payment is past due", href: "/admin/customers/t-1", occurred_at: "2026-12-18T10:00:00Z" },
];

beforeEach(() => {
  notifications.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

it("shows how many notifications need attention", async () => {
  notifications.mockResolvedValue({ items, attention: 2, observed_at: "2026-12-18T14:05:00Z" });
  renderAdmin(<NotificationsBell />);
  const bell = await screen.findByRole("button", { name: "Notifications (2)" });
  await userEvent.click(bell);
  expect(await screen.findByRole("link", { name: "Database is down" })).toHaveAttribute("href", "/admin/health");
  expect(screen.getByRole("link", { name: "Acme: payment is past due" })).toHaveAttribute(
    "href",
    "/admin/customers/t-1",
  );
});

it("says when nothing needs attention", async () => {
  notifications.mockResolvedValue({ items: [], attention: 0, observed_at: "2026-12-18T14:05:00Z" });
  renderAdmin(<NotificationsBell />);
  await userEvent.click(await screen.findByRole("button", { name: "Notifications (0)" }));
  expect(await screen.findByText("Nothing needs attention.")).toBeInTheDocument();
});

it("refetches every 60 seconds", async () => {
  vi.useFakeTimers();
  notifications.mockResolvedValue({ items: [], attention: 0, observed_at: "2026-12-18T14:05:00Z" });
  renderAdmin(<NotificationsBell />);
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(notifications).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(notifications).toHaveBeenCalledTimes(2);
});
