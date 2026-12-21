import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parseFile } from "./csvImport";
import { useAuthStore } from "@/stores/auth";

vi.mock("@/lib/firebase", () => ({ firebaseEnabled: true, firebaseAuth: null }));
describe("browser release safety", () => {
  it("rejects legacy Excel before decoding it", async () => {
    const result = await parseFile({name:"stock.xls"} as File);
    expect(result.errors.join(" ")).toContain(".xlsx");
  });
  it("keeps Firebase tokens in memory", () => {
    useAuthStore.getState().replaceToken("temporary");
    expect(localStorage.getItem("sanket.dev.token")).toBeNull();
  });
  it("uses an ephemeral WebSocket ticket", () => {
    const source=readFileSync("src/hooks/useWebSocket.ts","utf8");
    expect(source).not.toContain("?token=");
    expect(source).toContain("?ticket=");
  });
  it("only loads ExcelJS on demand", () => {
    expect(readFileSync("src/utils/csvImport.ts","utf8")).toContain('import("exceljs")');
  });
  it("reports only scrubbed failures and shows offline status", () => {
    expect(readFileSync("src/components/ErrorBoundary.tsx","utf8")).toContain("import.meta.env.DEV");
    expect(readFileSync("src/App.tsx","utf8")).toContain("OfflineBanner");
  });
});
