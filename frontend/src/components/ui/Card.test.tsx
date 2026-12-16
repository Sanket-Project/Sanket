import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Card } from "./Card";

it("renders a section card as a region named by its title", () => {
  render(<Card as="section" title="Inventory snapshot">rows</Card>);
  expect(screen.getByRole("region", { name: "Inventory snapshot" })).toHaveTextContent("rows");
});

it("lets an explicit label name a section card instead of its title", () => {
  render(<Card as="section" aria-label="Stock actions" title="Review demand and stock">body</Card>);
  expect(screen.getByRole("region", { name: "Stock actions" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Review demand and stock" })).not.toBeInTheDocument();
});

it("stays a plain container by default", () => {
  render(<Card title="Notes">body</Card>);
  expect(screen.queryByRole("region")).not.toBeInTheDocument();
});

it("puts its icon in a square tinted with the colour it is given", () => {
  render(<Card title="Buy plan" icon={<span data-testid="icon" />} hue="teal">body</Card>);
  expect(screen.getByTestId("icon").parentElement).toHaveClass("tone-teal", "tone-soft", "tone-icon");
});
