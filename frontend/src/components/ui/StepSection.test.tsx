import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { StepSection } from "./StepSection";

it("names a numbered section by its title, without reading the number", () => {
  render(<StepSection step={1} title="What we predict"><p>body</p></StepSection>);
  expect(screen.getByRole("region", { name: "What we predict" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "What we predict" })).toBeInTheDocument();
});

it("swaps the number for a one-line hint saying what the section is for", () => {
  render(<StepSection step={2} title="Product by product" hint="Every SKU's next weeks"><p>body</p></StepSection>);
  const heading = screen.getByRole("heading", { level: 2, name: /Product by product/ });
  expect(heading).toHaveTextContent("Every SKU's next weeks");
  expect(heading).not.toHaveTextContent("2");
  expect(screen.getByRole("region", { name: "Product by product" })).toBeInTheDocument();
});
