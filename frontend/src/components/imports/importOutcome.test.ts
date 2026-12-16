import { describe, expect, it } from "vitest";
import type { PlanConfirmResult, UploadResult } from "@/api/integrations";
import { combineSummaries, importOutcome, summarizeFailure, summarizeModalImport, summarizePlan, summarizeUpload } from "./importOutcome";

const counts = (c: Partial<Record<"created" | "updated" | "unchanged" | "skipped" | "failed", number>>) =>
  ({ created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, ...c });

const upload = (r: Partial<UploadResult>): UploadResult => ({
  provider: "csv_upload", kind: "products", rows_total: 0, rows_imported: 0, rows_skipped: 0, products_created: 0, skus_created: 0,
  inventory_rows: 0, sales_rows: 0, rows_inserted: 0, rows_unchanged: 0, rows_updated: 0, identity_mode: null, warnings: [], errors: [], ...r,
});

describe("importOutcome", () => {
  it.each([
    ["complete", counts({ created: 9 })],
    ["complete", counts({ updated: 4 })],
    ["partial", counts({ created: 7, skipped: 2 })],
    ["partial", counts({ updated: 1, failed: 1 })],
    ["nothing_new", counts({ unchanged: 12 })],
    ["nothing_new", counts({ unchanged: 12, skipped: 1 })],
    ["failed", counts({ skipped: 3 })],
    ["failed", counts({ failed: 5 })],
    ["failed", counts({})],
  ])("calls %s for %o", (outcome, c) => {
    expect(importOutcome(c)).toBe(outcome);
  });
});

describe("summaries from each import path", () => {
  it("reads a product upload as new SKUs, refreshed SKUs and new products", () => {
    const summary = summarizeUpload(upload({ kind: "products", rows_total: 10, rows_imported: 9, skus_created: 6, products_created: 3, rows_skipped: 1, errors: ["Row 4: missing SKU or product name"] }));
    expect(summary.outcome).toBe("partial");
    expect(summary.counts).toMatchObject({ created: 6, updated: 3, skipped: 1, productsCreated: 3 });
    expect(summary.errors).toEqual(["Row 4: missing SKU or product name"]);
    expect(summary.destination).toBe("/workspace/products");
  });

  it("reads a repeated sales upload as already imported, not as new", () => {
    const summary = summarizeUpload(upload({ kind: "sales", identity_mode: "transaction", rows_total: 40, rows_unchanged: 40 }));
    expect(summary.outcome).toBe("nothing_new");
    expect(summary.destination).toBe("/workspace/sales-analytics");
  });

  it("reads an inventory upload as stock positions saved", () => {
    const summary = summarizeUpload(upload({ kind: "inventory", rows_total: 5, rows_imported: 5, inventory_rows: 5 }));
    expect(summary).toMatchObject({ outcome: "complete", destination: "/workspace/inventory" });
    expect(summary.counts.created).toBe(5);
  });

  it("treats duplicates from the page importers as already present and invalid rows as skipped", () => {
    const summary = summarizeModalImport({ created: 2, skipped: 3, failed: 1, errors: [{ row: { name: "Kurta" }, reason: "Category is required" }] }, 4);
    expect(summary.counts).toMatchObject({ created: 2, unchanged: 3, skipped: 4, failed: 1 });
    expect(summary.outcome).toBe("partial");
    expect(summary.errors).toEqual(["Kurta: Category is required"]);
  });

  it("records rows left out at review, which the server never sees", () => {
    const summary = summarizeUpload(upload({ kind: "products", rows_total: 2, rows_imported: 2, skus_created: 2, products_created: 1 }), 1);
    expect(summary.outcome).toBe("complete");
    expect(summary.excluded).toBe(1);
    expect(summary.notes).toEqual(["1 row you left out at review was not imported."]);
    expect(summarizeUpload(upload({ kind: "products", rows_total: 2, rows_imported: 2, skus_created: 2 })).excluded ?? 0).toBe(0);
  });

  it("adds up a smart import across its destinations and keeps left-out summary rows as a note", () => {
    const result: PlanConfirmResult = {
      destinations: {
        products: { rows_imported: 9, skus_created: 9, products_created: 3 },
        inventory: { inventory_rows: 9 },
        sales: { rows_inserted: 20, rows_updated: 1, rows_unchanged: 4 },
      },
      rows_excluded: 2,
    };
    const summary = summarizePlan(result);
    expect(summary.counts).toMatchObject({ created: 38, updated: 1, unchanged: 4, productsCreated: 3 });
    expect(summary.outcome).toBe("complete");
    expect(summary.notes).toEqual(["2 summary or total rows were left out on purpose."]);
    expect(summary.excluded).toBe(2);
    expect(summary.destination).toBe("/workspace/sales-analytics");
  });

  it("reports a rejected import as nothing imported, with the server's reason", () => {
    const summary = summarizeFailure("File is missing required column(s) for sales: quantity");
    expect(summary.outcome).toBe("failed");
    expect(summary.errors).toEqual(["File is missing required column(s) for sales: quantity"]);
  });

  it("combines several files into one result", () => {
    const combined = combineSummaries([summarizeUpload(upload({ kind: "inventory", inventory_rows: 2, rows_imported: 2 })), summarizeFailure("bad file")]);
    expect(combined.outcome).toBe("partial");
    expect(combined.counts.created).toBe(2);
    expect(combined.errors).toEqual(["bad file"]);
  });
});
