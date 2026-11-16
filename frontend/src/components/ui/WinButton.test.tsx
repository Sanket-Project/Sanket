import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WinButton } from "./WinButton";

it("keeps one accessible name while the win message stays decorative", () => {
  const onClick = vi.fn();
  render(<WinButton winLabel="You're ahead of demand" onClick={onClick}>Plan my next order</WinButton>);
  const button = screen.getByRole("button", { name: "Plan my next order" });
  expect(button).toHaveClass("btn-primary", "btn-win");
  expect(screen.getByText("You're ahead of demand").closest("[aria-hidden='true']")).not.toBeNull();
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
});

it("swaps only where hover exists, on keyboard focus too, and without motion when reduced", () => {
  const css = readFileSync("src/styles/index.css", "utf8");
  expect(css).toMatch(/@media \(hover: hover\)\s*\{[^@]*\.btn-win:hover/);
  expect(css).toContain(".btn-win:focus-visible .btn-win__win");
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.btn-win/);
  expect(css).toContain("#0E8053");
});
