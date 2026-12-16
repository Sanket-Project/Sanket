import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { PageActionsScope, PageActionsSlot } from "./PageActions";
import { PageHeader } from "./PageHeader";

it("moves the page's actions into its main card when the card marks a spot", () => {
  render(<PageActionsScope>
    <PageHeader title="Decisions" actions={<button type="button">Recompute</button>} />
    <section aria-label="Main card"><h2>Open decisions</h2><PageActionsSlot /></section>
  </PageActionsScope>);
  const card = screen.getByRole("region", { name: "Main card" });
  expect(within(card).getByRole("button", { name: "Recompute" })).toBeInTheDocument();
  expect(within(card).getByRole("group", { name: "Decisions actions" })).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Recompute" })).toHaveLength(1);
});

it("keeps the actions on their own row when no card marks a spot", () => {
  const { container } = render(<PageActionsScope>
    <PageHeader title="Inventory" actions={<button type="button">Refresh</button>} />
    <p>Loading…</p>
  </PageActionsScope>);
  expect(within(container.querySelector("header")!).getByRole("button", { name: "Refresh" })).toBeInTheDocument();
});

it("works with no scope at all", () => {
  render(<PageHeader title="Sales" actions={<button type="button">Export</button>} />);
  expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
});
