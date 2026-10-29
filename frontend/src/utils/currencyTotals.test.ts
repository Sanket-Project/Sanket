import { expect, it } from "vitest";
import { totalText } from "@/utils/currencyTotals";

const fmt = (n: number, c: string | null) => `${c}:${n}`;

it("formats a single-currency total, joins per-currency totals, and never invents a zero", () => {
  expect(totalText(5, "INR", {}, "x", fmt)).toBe("INR:5");
  expect(totalText(null, null, { INR: { x: 1 }, USD: { x: 2 } }, "x", fmt)).toBe("INR:1 · USD:2");
  expect(totalText(null, null, { INR: { x: 1 }, USD: {} }, "x", fmt)).toBe("INR:1");
  expect(totalText(null, null, { INR: {} }, "x", fmt)).toBeNull();
});
