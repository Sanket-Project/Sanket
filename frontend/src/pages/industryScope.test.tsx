import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { eventTypesFor } from "@/api/webhooks";
import { FOCUS_EXAMPLES } from "@/components/settings/FocusProfileCard";

it("offers pharma batch events only to pharma", () => {
  expect(eventTypesFor("fashion").some((e) => e.startsWith("pharma_batch."))).toBe(false);
  expect(eventTypesFor("pharma")).toContain("pharma_batch.released");
});

it("gives each industry its own focus examples", () => {
  expect(FOCUS_EXAMPLES.fashion).toBe("kurta, linen, festive wear");
  expect(FOCUS_EXAMPLES.agrocenter).toBe("rice, paddy, fertilizer");
  const source = readFileSync("src/components/settings/FocusProfileCard.tsx", "utf8");
  expect(source).not.toContain("A rice mill might track");
});

it("shows batch expiry warnings only to pharma", () => {
  const source = readFileSync("src/pages/Settings.tsx", "utf8");
  expect(source).toMatch(/industry === "pharma"[\s\S]{0,200}Batch expiry warnings/);
});
