// src/components/dashboard/ClientReports.test.tsx
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { ClientReports, type ClientReportData } from "./ClientReports";

const report: ClientReportData = {
  industry: "fashion", currency: "INR", imported_at: "2026-10-20T00:00:00Z",
  sales: { period: "Apr–Sep 2026", net_amount: 1000, net_units: 10, rows: 2, stores: [{ name: "North", net_amount: 600, net_units: 6 }, { name: "South", net_amount: 400, net_units: 4 }] },
  gross_profit: { period: "Apr–Sep 2026", net_sales: 1000, sales_ex_tax: 900, cogs_ex_tax: 500, profit: 400, margin_pct: 44.4, rows: 2,
    stores: [{ name: "North", profit: 100, sales_ex_tax: 500 }, { name: "South", profit: 300, sales_ex_tax: 400 }], top_skus: [{ sku: "K-1", profit: 50, units: 2 }] },
  purchases: { period: "Apr–Sep 2026", net_amount: 700, net_units: 7, rows: 3, suppliers: [{ name: "Acme", net_amount: 700, net_units: 7 }] },
  limitations: ["Reports are not reconciled."], sources: ["sales.xlsx"],
};

it("lists report tables with captions, row headers and sortable profit", () => {
  render(<ClientReports report={report} />);
  const table = screen.getByRole("table", { name: "Profit by branch" });
  expect(within(table).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["South", "North"]);
  fireEvent.click(within(table).getByRole("button", { name: /Gross profit/ }));
  expect(within(table).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["North", "South"]);
  expect(screen.getByRole("table", { name: "Supplier purchases" })).toBeInTheDocument();
});
