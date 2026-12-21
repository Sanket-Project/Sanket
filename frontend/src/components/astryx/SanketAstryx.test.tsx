import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { SanketAstryx } from "./SanketAstryx";

it("maps SANKET tokens onto Astryx variables around its children", () => {
  render(<SanketAstryx><p>inside</p></SanketAstryx>);
  const scope = screen.getByText("inside").parentElement as HTMLElement;
  expect(scope.style.getPropertyValue("--color-accent")).toBe("var(--accent)");
  expect(scope.style.getPropertyValue("--font-family-body")).toContain("DM Sans");
});

it("is the only place the mapping lives", () => {
  for (const page of ["src/pages/ReleaseAdmin.tsx"]) {
    expect(readFileSync(page, "utf8")).not.toContain("--color-accent");
  }
});
