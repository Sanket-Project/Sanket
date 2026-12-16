import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ImportModal } from "./ImportModal";

vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

const base = {
  open: true,
  title: "Import products",
  description: "Upload a file",
  requiredColumns: ["name"],
  onParse: vi.fn(),
  onImport: vi.fn(),
  onDownloadTemplate: vi.fn(),
};
const manualEntry = { label: "Single item", content: <p>Manual form</p>, onSubmit: vi.fn(), submitLabel: "Create item" };

it("is a named dialog that closes on Escape", async () => {
  const onClose = vi.fn();
  render(<ImportModal {...base} onClose={onClose} defaultTab="import" />);
  expect(screen.getByRole("dialog", { name: "Import products" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it("switches between manual entry and bulk import with radios", async () => {
  render(<ImportModal {...base} onClose={vi.fn()} manualEntry={manualEntry} />);
  expect(screen.getByRole("radio", { name: "Single item" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText("Manual form")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: "Bulk Import (CSV)" }));
  expect(screen.queryByText("Manual form")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Download template CSV/ })).toBeInTheDocument();
});

it("parses a chosen file and imports the valid rows", async () => {
  const onParse = vi.fn().mockResolvedValue({
    parsed: { headers: ["name"], rows: [{ name: "Tee" }], errors: [] },
    validation: { valid: [{ name: "Tee" }], invalid: [] },
  });
  const onImport = vi.fn().mockResolvedValue({ created: 1, skipped: 0, failed: 0, errors: [] });
  const onClose = vi.fn();
  const { baseElement } = render(<ImportModal {...base} onClose={onClose} defaultTab="import" onParse={onParse} onImport={onImport} />);
  await userEvent.upload(baseElement.querySelector('input[type="file"]') as HTMLInputElement, new File(["name"], "items.csv"));
  await userEvent.click(await screen.findByRole("button", { name: "Import 1 rows" }));
  // The upload screen gives way to the result: no template column, no dropzone, one way out.
  const dialog = await screen.findByRole("dialog", { name: "Import complete" });
  expect(screen.queryByRole("button", { name: /Download template CSV/ })).not.toBeInTheDocument();
  expect(baseElement.querySelector('input[type="file"]')).toBeNull();
  expect(dialog).toHaveTextContent("Every row in the file was saved.");
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onClose).toHaveBeenCalledOnce();
});

it("shows duplicates as already present and invalid rows as skipped, without claiming success", async () => {
  const onParse = vi.fn().mockResolvedValue({
    parsed: { headers: ["name"], rows: [{ name: "Tee" }, { name: "Kurta" }, { name: "" }], errors: [] },
    validation: { valid: [{ name: "Tee" }, { name: "Kurta" }], invalid: [{ rowIndex: 4, reason: "name is required" }] },
  });
  const onImport = vi.fn().mockResolvedValue({ created: 0, skipped: 2, failed: 0, errors: [] });
  const { baseElement } = render(<ImportModal {...base} onClose={vi.fn()} defaultTab="import" onParse={onParse} onImport={onImport} />);
  await userEvent.upload(baseElement.querySelector('input[type="file"]') as HTMLInputElement, new File(["name"], "items.csv"));
  await userEvent.click(await screen.findByRole("button", { name: "Import 2 rows" }));
  const dialog = await screen.findByRole("dialog", { name: "Nothing new to import" });
  expect(dialog).toHaveTextContent("Already present2");
  expect(dialog).toHaveTextContent("Invalid rows skipped1");
});

it("reports a failed import as nothing imported", async () => {
  const onParse = vi.fn().mockResolvedValue({
    parsed: { headers: ["name"], rows: [{ name: "Tee" }], errors: [] },
    validation: { valid: [{ name: "Tee" }], invalid: [] },
  });
  const onImport = vi.fn().mockRejectedValue(new Error("Server unavailable"));
  const { baseElement } = render(<ImportModal {...base} onClose={vi.fn()} defaultTab="import" onParse={onParse} onImport={onImport} />);
  await userEvent.upload(baseElement.querySelector('input[type="file"]') as HTMLInputElement, new File(["name"], "items.csv"));
  await userEvent.click(await screen.findByRole("button", { name: "Import 1 rows" }));
  expect(await screen.findByRole("dialog", { name: "Nothing was imported" })).toHaveTextContent("Server unavailable");
  expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument();
});

it("carries no leftover glass, gradient, hex or broken colour classes", () => {
  const source = readFileSync("src/components/ui/ImportModal.tsx", "utf8");
  expect(source).not.toMatch(/glass-|animate-bounce|animate-pulse-glow|slate-|rgba\(|#[0-9A-Fa-f]{6}|\*\*External/);
});
