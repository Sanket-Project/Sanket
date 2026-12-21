import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { Figure, ObservedAt } from "./Figure";

it("ObservedAt labels UTC", () => {
  render(<ObservedAt at="2026-12-18T14:05:42Z" />);
  expect(screen.getByText("As of 14:05 UTC")).toBeInTheDocument();
});

it("shows a value with its unit and window, and the source behind a disclosure", async () => {
  render(<Figure label="Active customers" value="42" unit="workspaces" window="Now" source="tenants, kind customer" />);
  expect(screen.getByText("Active customers")).toBeInTheDocument();
  expect(screen.getByText("42")).toBeInTheDocument();
  expect(screen.getByText("workspaces")).toBeInTheDocument();
  expect(screen.getByText("Now")).toBeInTheDocument();
  // jsdom cannot compute the collapse styles, so read the disclosure state the trigger exposes.
  const trigger = screen.getByRole("button", { name: /Where this comes from/ });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(document.getElementById(trigger.getAttribute("aria-controls") ?? "")).toHaveTextContent(
    "tenants, kind customer",
  );
});

it("says Not available and why when there is no value", () => {
  render(
    <Figure
      label="MRR"
      value={null}
      unit="per month"
      window="This month"
      source="subscriptions"
      unavailableReason="PLATFORM_DATABASE_URL is not configured"
    />,
  );
  expect(screen.getByText("Not available")).toBeInTheDocument();
  expect(screen.getByText("PLATFORM_DATABASE_URL is not configured")).toBeInTheDocument();
});
