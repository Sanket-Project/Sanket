import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ImportOutcomeModal } from "./ImportOutcomeModal";
import { summarizeFailure, summarizeUpload } from "./importOutcome";
import type { UploadResult } from "@/api/integrations";

const upload = (r: Partial<UploadResult>): UploadResult => ({
  provider: "csv_upload", kind: "products", rows_total: 0, rows_imported: 0, rows_skipped: 0, products_created: 0, skus_created: 0,
  inventory_rows: 0, sales_rows: 0, rows_inserted: 0, rows_unchanged: 0, rows_updated: 0, identity_mode: null, warnings: [], errors: [], ...r,
});

describe("ImportOutcomeModal", () => {
  it("shows a complete import with its counts and one Done button", async () => {
    const onDone = vi.fn();
    render(<ImportOutcomeModal summary={summarizeUpload(upload({ rows_total: 9, rows_imported: 9, skus_created: 9, products_created: 3 }))} onDone={onDone} />);
    const dialog = screen.getByRole("dialog", { name: "Import complete" });
    expect(within(dialog).getByText("New SKUs").nextElementSibling).toHaveTextContent(/^9$/);
    expect(within(dialog).getByText("New products").nextElementSibling).toHaveTextContent(/^3$/);
    expect(within(dialog).queryByText("Failed rows")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("names a partial import and lists what was left out", () => {
    render(<ImportOutcomeModal summary={summarizeUpload(upload({ rows_total: 10, rows_imported: 9, skus_created: 9, rows_skipped: 1, errors: ["Row 7: SKU X: size Q is not a recognised size"] }))} onDone={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Imported, with some rows left out" });
    expect(within(dialog).getByText("Row 7: SKU X: size Q is not a recognised size")).toBeInTheDocument();
  });

  it("does not claim every row of the file was saved when rows were left out at review", () => {
    render(<ImportOutcomeModal summary={summarizeUpload(upload({ rows_total: 2, rows_imported: 2, skus_created: 2, products_created: 1 }), 1)} onDone={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Import complete" });
    expect(dialog).toHaveTextContent("Every row you kept was saved.");
    expect(dialog).not.toHaveTextContent("Every row in the file was saved.");
    expect(dialog).toHaveTextContent("1 row you left out at review was not imported.");
  });

  it("says plainly when nothing new was imported", () => {
    render(<ImportOutcomeModal summary={summarizeUpload(upload({ kind: "sales", identity_mode: "transaction", rows_total: 40, rows_unchanged: 40 }))} onDone={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Nothing new to import" })).toHaveTextContent("Every row in this file is already in SANKET.");
  });

  it("never calls a rejected import a success", async () => {
    const onDone = vi.fn();
    render(<ImportOutcomeModal summary={summarizeFailure("File is missing required column(s) for sales: quantity")} onDone={onDone} />);
    const dialog = screen.getByRole("dialog", { name: "Nothing was imported" });
    expect(dialog).toHaveTextContent("File is missing required column(s) for sales: quantity");
    expect(within(dialog).queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "OK" }));
    expect(onDone).toHaveBeenCalledOnce();
  });
});
