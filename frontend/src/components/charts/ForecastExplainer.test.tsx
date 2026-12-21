import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ForecastExplainer } from "./ForecastExplainer";

it("explains all three quantiles", () => {
  render(<ForecastExplainer />);
  for (const q of ["P10", "P50", "P90"]) expect(screen.getByText(q)).toBeInTheDocument();
  expect(screen.getByText(/90% chance demand exceeds this/)).toBeInTheDocument();
});

it("does not colour a quantile as good or bad", () => {
  const source = readFileSync("src/components/charts/ForecastExplainer.tsx", "utf8");
  expect(source).not.toMatch(/rose-|emerald-|glass/);
});

it("leads with its point and leaves the title to the section it sits in", () => {
  render(<ForecastExplainer />);
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  expect(screen.getByText("Each SKU gets three numbers, not one")).toBeInTheDocument();
});
