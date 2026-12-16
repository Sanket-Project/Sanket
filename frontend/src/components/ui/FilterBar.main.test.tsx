import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { FilterBar } from "./FilterBar";
import { PageActionsScope } from "./PageActions";
import { PageHeader } from "./PageHeader";

it("as the page's main card, holds the filters and the page's actions together", () => {
  render(<PageActionsScope>
    <PageHeader title="Products" actions={<button type="button">Export CSV</button>} />
    <FilterBar main label="Product filters" filters={<input aria-label="Search" />} />
  </PageActionsScope>);
  const bar = screen.getByRole("group", { name: "Product filters" });
  expect(bar).toHaveAttribute("data-main-card");
  expect(within(bar).getByRole("button", { name: "Export CSV" })).toBeInTheDocument();
  expect(within(bar).getByRole("textbox", { name: "Search" })).toBeInTheDocument();
});

it("stays a plain row elsewhere", () => {
  render(<FilterBar label="Table filters" filters={<input aria-label="Search" />} />);
  expect(screen.getByRole("group", { name: "Table filters" })).not.toHaveAttribute("data-main-card");
});
