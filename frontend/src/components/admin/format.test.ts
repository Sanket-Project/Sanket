import { expect, it } from "vitest";
import { formatAge, formatCount, formatInr, formatUtcDate, formatUtcDateTime, NONE_YET } from "./format";

const now = new Date("2026-12-18T14:05:00Z");

it("formats UTC dates and times the same in every timezone", () => {
  expect(formatUtcDate("2026-12-18T23:30:00Z")).toBe("18 Dec 2026");
  expect(formatUtcDate("2026-12-18")).toBe("18 Dec 2026");
  expect(formatUtcDateTime("2026-12-18T14:05:59Z")).toBe("18 Dec 2026, 14:05 UTC");
  expect(formatUtcDateTime("2026-01-02T03:04:00+05:30")).toBe("1 Jan 2026, 21:34 UTC");
});

it("says how long ago, in words", () => {
  expect(formatAge(null, now)).toBe("never");
  expect(formatAge("2026-12-18T14:04:30Z", now)).toBe("just now");
  expect(formatAge("2026-12-18T14:20:00Z", now)).toBe("just now");
  expect(formatAge("2026-12-18T14:00:00Z", now)).toBe("5 min ago");
  expect(formatAge("2026-12-18T11:00:00Z", now)).toBe("3 h ago");
  expect(formatAge("2026-12-17T14:00:00Z", now)).toBe("1 day ago");
  expect(formatAge("2026-12-16T09:00:00Z", now)).toBe("2 days ago");
});

it("formats counts and rupees with Indian grouping", () => {
  expect(formatCount(1234567)).toBe("12,34,567");
  expect(formatCount(0)).toBe("0");
  expect(formatInr(10000000)).toBe("₹1,00,000");
  expect(formatInr(12345)).toBe("₹123");
  expect(formatInr(0)).toBe("₹0");
  expect(NONE_YET).toBe("None yet");
});
