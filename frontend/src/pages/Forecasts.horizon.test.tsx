import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { horizonOptions } from "./Forecasts";

it("puts the workspace horizon first among the presets and marks it", () => {
  expect(horizonOptions("fashion", 26)).toEqual([
    { value: "4", label: "4w" },
    { value: "8", label: "8w" },
    { value: "12", label: "12w" },
    { value: "26", label: "26w · your plan" },
  ]);
  expect(horizonOptions("fashion", 20).map((o) => o.value)).toEqual(["4", "8", "12", "20", "26"]);
});

it("no longer hard-codes a recommended horizon that disagrees with the workspace", () => {
  const source = readFileSync("src/pages/Forecasts.tsx", "utf8");
  expect(source).not.toMatch(/matches seasonal sell-through planning cycle|recommended: true/);
});
