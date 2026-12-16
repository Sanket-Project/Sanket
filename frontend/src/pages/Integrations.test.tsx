import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntegrationsPage, UploadPanel } from "./Integrations";

const api = vi.hoisted(() => ({ analyze: vi.fn(), upload: vi.fn(), success: vi.fn(), error: vi.fn(), catalog: vi.fn(), disconnect: vi.fn() }));
vi.mock("@/api/integrations", () => ({ integrationsApi: api }));
vi.mock("react-hot-toast", () => ({ default: { success: api.success, error: api.error } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

/**
 * Source-level assertion. Integrations is a 950-line page of provider panels
 * behind a modal and a live catalog query; what matters here is a single fact
 * that is plainly visible in the source — it no longer offers, or sends, a
 * target industry. The server refuses a mismatched one either way.
 */
const source = readFileSync("src/pages/Integrations.tsx", "utf8");

describe("integrations", () => {
  it("uses the shared sheet and confidence review for enhanced analysis", async () => {
    api.analyze.mockResolvedValue({ headers: ["SKU", "Qty", "Date"], suggested_mapping: {}, sample_rows: [],
      analysis_token: "token", fields: ["sku", "quantity", "timestamp"], tables: [{ id: "t", sheet: "Sales", header_start: 2, header_end: 2,
        rows_total: 1, columns: [], mapping: { sku: "c1", quantity: "c2", timestamp: "c3" }, mapping_source: "saved",
        confidence: {}, provenance: {}, ai_state: "disabled", sample_rows: [], exclusions: [], review_rows: [], warnings: [], warning_count: 0 }] });
    const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><UploadPanel onDone={vi.fn()} /></MemoryRouter></QueryClientProvider>);
    await userEvent.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(["data"], "sales.csv"));
    expect(await screen.findByText(/Saved workspace format/)).toBeInTheDocument();
  });
  it("sends period identity when totals are selected and reports unchanged rows", async () => {
    api.analyze.mockResolvedValue({ headers: ["sku", "qty", "date"], sample_rows: [],
      suggested_mapping: { sku: "sku", quantity: "qty", timestamp: "date" } });
    api.upload.mockResolvedValue({ kind: "sales", rows_inserted: 0, rows_unchanged: 459,
      rows_updated: 0, rows_skipped: 0, identity_mode: "period", warnings: [] });
    const done = vi.fn();
    const client = new QueryClient();
    client.setQueryData(["dashboard-forecast", "fashion"], { rows: [{ p50: 10 }] });
    client.setQueryData(["dashboard-history", "fashion"], { series: [] });
    const Where = () => <output aria-label="location">{useLocation().pathname}</output>;
    const { container } = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/workspace/integrations"]}><UploadPanel onDone={done} /><Where /></MemoryRouter></QueryClientProvider>);
    const user = userEvent.setup();
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(["sku,qty,date"], "sales.csv"));
    await user.click(await screen.findByLabelText(/Daily or weekly totals/));
    await user.click(screen.getByRole("button", { name: /^import$/i }));
    // A replayed file is called what it is, on a result screen rather than a toast.
    const dialog = await screen.findByRole("dialog", { name: "Nothing new to import" });
    expect(within(dialog).getByText("Already imported").nextElementSibling).toHaveTextContent("459");
    expect(done).not.toHaveBeenCalled();
    expect(api.upload).toHaveBeenCalledWith(expect.any(File), "sales", expect.any(Object), { identity: "period", currency: undefined });
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(api.success).not.toHaveBeenCalled();
    expect(screen.getByRole("status", { name: "location" })).toHaveTextContent("/workspace/sales-analytics");
    expect(client.getQueryState(["dashboard-forecast", "fashion"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["dashboard-history", "fashion"])?.isInvalidated).toBe(true);
  });

  it("never sends a target industry", () => {
    expect(source).not.toMatch(/target_industry/);
  });

  it("offers no industry selector", () => {
    expect(source).not.toMatch(/Target industry/i);
    expect(source).not.toMatch(/setIndustry/);
  });
});

const tally = { key: "tally_prime", name: "Tally", category: "erp", availability: "live", summary: "Accounts", feeds: ["sales"], auth_fields: [], icon: "plug", accent: "teal", status: "connected", connected: true, supports_sync: false };
const renderHub = (state?: Record<string, unknown>) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[{ pathname: "/workspace/integrations", state }]}><IntegrationsPage /></MemoryRouter>
  </QueryClientProvider>,
);
const csvUpload = { key: "csv_upload", name: "CSV / Excel upload", category: "files", availability: "live", summary: "Upload a file", feeds: ["sales"], auth_fields: [], icon: "upload", accent: "teal", status: "available", connected: false, supports_sync: false };

describe("integrations hub", () => {
  it("shows a failed catalogue as a failure, not as zero sources", async () => {
    api.catalog.mockRejectedValue(new Error("down"));
    renderHub();
    expect(await screen.findByRole("button", { name: "Retry catalogue" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Integrations Hub" })).toBeInTheDocument();
    expect(screen.queryByText(/0 sources/)).not.toBeInTheDocument();
  });

  it("asks before disconnecting a live source", async () => {
    api.catalog.mockResolvedValue({ total: 1, live: 1, connected: 1, groups: [{ category: "erp", label: "ERP", connectors: [tally] }] });
    api.disconnect.mockResolvedValue(undefined);
    renderHub();
    await userEvent.click((await screen.findAllByRole("button", { name: /Tally/ }))[0]);
    await userEvent.click(within(screen.getByRole("dialog", { name: "Tally" })).getByRole("button", { name: "Disconnect" }));
    expect(api.disconnect).not.toHaveBeenCalled();
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Disconnect Tally?" })).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(api.disconnect).toHaveBeenCalledWith("tally_prime"));
  });

  it("filters by status with radios and offers a clear action", async () => {
    api.catalog.mockResolvedValue({ total: 1, live: 1, connected: 1, groups: [{ category: "erp", label: "ERP", connectors: [tally] }] });
    renderHub();
    await userEvent.click(await screen.findByRole("radio", { name: "Attention" }));
    expect(screen.getByText("No connectors match these filters")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters (1)" }));
    expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
  });

  it("opens the file upload when quick actions asks for it", async () => {
    api.catalog.mockResolvedValue({ total: 2, live: 2, connected: 1, groups: [
      { category: "erp", label: "ERP", connectors: [tally] }, { category: "files", label: "Files", connectors: [csvUpload] }] });
    renderHub({ openConnector: "csv_upload" });
    expect(await screen.findByRole("dialog", { name: "CSV / Excel upload" })).toBeInTheDocument();
  });

  it("says plainly when the upload connector is not listed", async () => {
    api.error.mockClear();
    api.catalog.mockResolvedValue({ total: 1, live: 1, connected: 1, groups: [{ category: "erp", label: "ERP", connectors: [tally] }] });
    renderHub({ openConnector: "csv_upload" });
    await waitFor(() => expect(api.error).toHaveBeenCalledWith("File upload isn't available in this workspace's connector list."));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says the connector list failed, not that upload is unavailable, when the catalogue cannot load", async () => {
    api.error.mockClear(); // the spy is shared across tests in this file
    api.catalog.mockRejectedValue(new Error("down"));
    renderHub({ openConnector: "csv_upload" });
    await waitFor(() => expect(api.error).toHaveBeenCalledWith("The connector list could not be loaded, so the file upload could not be opened. Use Retry catalogue."));
    expect(api.error).not.toHaveBeenCalledWith(expect.stringMatching(/isn't available/));
  });

  it("uses no off-palette classes", () => {
    expect(source).not.toMatch(/violet|cyan-/);
  });
});
