import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { NotificationsPage } from "./Notifications";

const api = vi.hoisted(() => ({ getWhatsApp: vi.fn(), previewDigest: vi.fn(), updateWhatsApp: vi.fn(), sendTest: vi.fn() }));
vi.mock("@/api/notifications", () => ({ notificationsApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

const config = { enabled: false, recipients: [{ phone: "+910000000000", name: "Asha", role: null }], send_hour: 8, timezone: "Asia/Kolkata", min_confidence: 60, max_items: 5, include_alerts: true };
const preview = { digest: { empty_reason: null }, body: "Order 60 units", characters: 14, would_send: false, recipients: [], delivery: { provider: "console", configured: false, detail: "Off." } };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NotificationsPage /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.getWhatsApp.mockResolvedValue({ config, delivery: { provider: "console", configured: false, detail: "Off." } });
  api.previewDigest.mockResolvedValue(preview);
});

it("shows a failed config as an error with retry, not a permanent loader", async () => {
  api.getWhatsApp.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry digest settings" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
});

it("says so when the preview cannot be built", async () => {
  api.previewDigest.mockRejectedValue(new Error("down"));
  renderPage();
  expect(await screen.findByText("Preview unavailable")).toBeInTheDocument();
});

it("labels the kit send-hour select and saves a change", async () => {
  api.updateWhatsApp.mockResolvedValue({ config: { ...config, send_hour: 9 } });
  renderPage();
  await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Send at" }), "9");
  await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() => expect(api.updateWhatsApp.mock.calls[0][0]).toMatchObject({ send_hour: 9 }));
});

it("names the sliders", async () => {
  renderPage();
  expect(await screen.findByRole("slider", { name: "Minimum confidence" })).toHaveValue("60");
  expect(screen.getByRole("slider", { name: "Items per message" })).toHaveValue("5");
});

it("uses tokens rather than raw colours", () => {
  expect(readFileSync("src/pages/Notifications.tsx", "utf8")).not.toMatch(/#[0-9a-fA-F]{6}/);
});
