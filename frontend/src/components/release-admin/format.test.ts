import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { serviceNote } from "./format";

it("never calls Chronos a native fallback", () => {
  for (const file of ["src/components/release-admin/Views.tsx", "src/pages/ReleaseAdmin.tsx"]) {
    expect(readFileSync(file, "utf8")).not.toContain("Native fallback");
  }
});

it("explains an unavailable worker", () => {
  expect(serviceNote({ name: "Release worker", status: "unavailable" })).toBe("Not running — jobs wait until it starts.");
  expect(serviceNote({ name: "Forecast worker", status: "unavailable" })).toBe("Not running — jobs wait until it starts.");
  expect(serviceNote({ name: "Release worker", status: "ready" })).toBeNull();
  expect(serviceNote({ name: "Redis", status: "unavailable" })).toBeNull();
});
