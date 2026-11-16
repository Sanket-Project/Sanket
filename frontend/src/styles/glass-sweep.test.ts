import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const PANEL = /rounded-2xl border border-line bg-surface(?=[\s"'`])/;
// Solid on purpose (spec §4.3). Elsewhere, a deliberately solid panel uses the `surface` class.
const SOLID_ON_PURPOSE = [
  /[\\/]components[\\/]ui[\\/]Table\.tsx$/, // data tables: numbers you compare sit on a solid surface
  /[\\/]components[\\/]buying[\\/]/, // the client's buying matrix keeps its own palette
  /[\\/]components[\\/]charts[\\/]kit[\\/]ChartFrame\.tsx$/, // chart plot areas stay solid
  // Outside the workspace shell there is no app wash behind the panel, so there is nothing to frost.
  /[\\/]components[\\/]auth[\\/]AuthCard\.tsx$/,
  /[\\/]pages[\\/](Legal|NotFound)\.tsx$/,
  /[\\/]pages[\\/]onboarding[\\/]/,
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

it("draws page panels on frosted glass, not hand-rolled solid boxes", () => {
  const offenders = sources("src")
    .filter((file) => !SOLID_ON_PURPOSE.some((rule) => rule.test(file)))
    .filter((file) => PANEL.test(readFileSync(file, "utf8")));
  expect(offenders).toEqual([]);
});
