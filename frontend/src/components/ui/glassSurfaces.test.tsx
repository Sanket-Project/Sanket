import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { Card } from "./Card";
import { MetricTile } from "./MetricTile";
import { Modal } from "./Modal";
import { Drawer } from "./Drawer";
import { Table } from "./Table";

it("draws cards and metric tiles on frosted glass", () => {
  render(<MemoryRouter>
    <Card as="section" title="Forecast">body</Card>
    <MetricTile label="Horizon" provenance="recorded" value={12} unit="weeks" hint="Saved horizon" />
  </MemoryRouter>);
  const card = screen.getByRole("region", { name: "Forecast" });
  expect(card).toHaveClass("surface-glass");
  expect(card).not.toHaveClass("bg-surface");
  expect(screen.getByText("Horizon").closest(".surface-glass")).not.toBeNull();
});

it("draws dialogs and drawers on the stronger glass", () => {
  render(<>
    <Modal open onClose={() => {}} title="Confirm">x</Modal>
    <Drawer open onClose={() => {}} title="Run details">y</Drawer>
  </>);
  expect(screen.getByText("Confirm").closest(".surface-glass-strong")).not.toBeNull();
  expect(screen.getByText("Run details").closest(".surface-glass-strong")).not.toBeNull();
});

it("keeps data tables on a solid surface so numbers stay legible", () => {
  type Row = { id: string };
  render(<Table<Row> caption="Rows" rowKey={(r) => r.id} data={[{ id: "a" }]}
    columns={[{ key: "id", header: "ID", render: (r) => r.id }]} />);
  const region = screen.getByRole("table", { name: "Rows" }).closest("div");
  expect(region).toHaveClass("bg-surface");
  expect(region).not.toHaveClass("surface-glass");
});
