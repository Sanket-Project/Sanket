import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Input } from "@/components/ui/Input";

it("marks a required field visibly without changing its accessible name", () => {
  render(<Input label="Product Name" required requiredMark />);
  expect(screen.getByLabelText("Product Name")).toBeRequired();
  expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true");
});
