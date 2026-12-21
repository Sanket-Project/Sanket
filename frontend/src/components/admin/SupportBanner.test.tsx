import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { adminKeys, type SupportSession } from "@/api/admin";
import { SupportBanner } from "./SupportBanner";
import { renderAdmin } from "./testUtils";

const TENANT = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-21T10:00:00Z");

const session = (secondsLeft: number): SupportSession => ({
  session_id: "s1",
  tenant_id: TENANT,
  reason: "Customer reported missing SKUs",
  expires_at: new Date(NOW.getTime() + secondsLeft * 1000).toISOString(),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

it("counts down every second", () => {
  renderAdmin(<SupportBanner session={session(125)} workspaceName="Acme Apparel" onEnd={vi.fn()} />);
  expect(screen.getByText("SUPPORT MODE · Acme Apparel · ends in 02:05")).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText("SUPPORT MODE · Acme Apparel · ends in 02:04")).toBeInTheDocument();
});

it("flips to ended at expiry and asks again", () => {
  const { client } = renderAdmin(<SupportBanner session={session(2)} workspaceName="Acme Apparel" onEnd={vi.fn()} />);
  const reset = vi.spyOn(client, "resetQueries");
  const invalidate = vi.spyOn(client, "invalidateQueries");
  client.setQueryData(adminKeys.support(TENANT), { session: session(2) });

  act(() => vi.advanceTimersByTime(2000));

  expect(screen.getByRole("status")).toHaveTextContent("Support session ended");
  expect(screen.queryByRole("button", { name: "End session" })).not.toBeInTheDocument();
  // By its own clock the page knows the session is over: it records that, not a re-ask
  // that a server a few seconds behind would still answer with the session.
  expect(client.getQueryData(adminKeys.support(TENANT))).toEqual({ session: null });
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: adminKeys.support(TENANT) });
  expect(reset).toHaveBeenCalledTimes(1);
  const { predicate } = reset.mock.calls[0][0] as { predicate: (q: { queryKey: readonly unknown[] }) => boolean };
  expect(predicate({ queryKey: adminKeys.customerTab(TENANT, "skus", { page: 2 }) })).toBe(true);
  expect(predicate({ queryKey: adminKeys.customerTab(TENANT, "users") })).toBe(false);
  expect(predicate({ queryKey: adminKeys.customerTab("other", "skus") })).toBe(false);

  act(() => vi.advanceTimersByTime(5000));
  expect(reset).toHaveBeenCalledTimes(1); // once, not every tick
});

it("reads ended when the server already ended it", () => {
  renderAdmin(<SupportBanner session={session(600)} workspaceName="Acme Apparel" onEnd={vi.fn()} isEnded />);
  expect(screen.getByRole("status")).toHaveTextContent("Support session ended");
});

it("ends the session from the banner", () => {
  const onEnd = vi.fn();
  renderAdmin(<SupportBanner session={session(600)} workspaceName="Acme Apparel" onEnd={onEnd} />);
  fireEvent.click(screen.getByRole("button", { name: "End session" }));
  expect(onEnd).toHaveBeenCalledTimes(1);
});
