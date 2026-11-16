import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { StepSection } from "./StepSection";

it("names a numbered section by its title, without reading the number", () => {
  render(<StepSection step={1} title="What we predict"><p>body</p></StepSection>);
  expect(screen.getByRole("region", { name: "What we predict" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "What we predict" })).toBeInTheDocument();
});
