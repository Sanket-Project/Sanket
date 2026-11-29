import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("leaves the horizon to the Planning card", () => {
  const source = readFileSync("src/components/settings/FocusProfileCard.tsx", "utf8");
  expect(source).not.toMatch(/custom_horizon_weeks|focus-horizon/);
});
