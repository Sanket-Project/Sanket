import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { HealthBadge } from "./HealthBadge";

it("pairs every badge with a word and lists reasons", () => {
  render(
    <HealthBadge
      badge={{ level: "red", label: "Needs attention", reasons: [{ code: "past_due", text: "Payment is past due" }] }}
    />,
  );
  expect(screen.getByText("Needs attention")).toBeInTheDocument();
  expect(screen.getByText("Payment is past due")).toBeInTheDocument();
});

it("hides reasons on request and keeps the icon out of the accessible name", () => {
  const { container } = render(
    <HealthBadge
      badge={{ level: "yellow", label: "Watch", reasons: [{ code: "trial_ending", text: "Trial ends in 3 days" }] }}
      showReasons={false}
    />,
  );
  expect(screen.getByText("Watch")).toBeInTheDocument();
  expect(screen.queryByText("Trial ends in 3 days")).not.toBeInTheDocument();
  const icons = container.querySelectorAll("svg");
  expect(icons.length).toBeGreaterThan(0);
  icons.forEach((icon) => expect(icon.closest("[aria-hidden='true']")).not.toBeNull());
});

it("shows a green badge with no reason list", () => {
  render(<HealthBadge badge={{ level: "green", label: "Healthy", reasons: [] }} />);
  expect(screen.getByText("Healthy")).toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});
