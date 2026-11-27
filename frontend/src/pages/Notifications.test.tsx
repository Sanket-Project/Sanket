import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { NotificationsPage } from "./Notifications";

const api = vi.hoisted(() => ({ getWhatsApp: vi.fn(), previewDigest: vi.fn(), updateWhatsApp: vi.fn(), sendTest: vi.fn() }));
const buying = vi.hoisted(() => ({ getSend: vi.fn(), updateSend: vi.fn(), sendTest: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'admin', tenantId: 'tenant-a', userId: 'admin-a' }));
vi.mock("@/api/buyingSheet", () => ({ buyingSheetApi: buying }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/api/notifications", () => ({ notificationsApi: api }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

const config = { enabled: false, recipients: [{ phone: "+910000000000", name: "Asha", role: null }], send_hour: 8, timezone: "Asia/Kolkata", min_confidence: 60, max_items: 5, include_alerts: true };
const preview = { digest: { empty_reason: null }, body: "Order 60 units", characters: 14, would_send: false, recipients: [], delivery: { provider: "console", configured: false, detail: "Off." } };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NotificationsPage /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'admin';
  buying.getSend.mockResolvedValue(emailSettings);
  buying.updateSend.mockResolvedValue(emailSettings);
  buying.sendTest.mockResolvedValue({ state: 'sent' });
  api.getWhatsApp.mockResolvedValue({ config, delivery: { provider: "console", configured: false, detail: "Off." } });
  api.previewDigest.mockResolvedValue(preview);
});

const emailSettings = {
  config: { enabled: false, recipients: ['buyer@example.com'], send_hour: 8, timezone: 'Asia/Kolkata', configured_by: 'admin-a', last_attempt_on: null, last_sent_on: null, last_status: null },
  delivery: { configured: false, detail: 'Email is not configured.' }, worker_enabled: false,
};

it('shows buying email settings even when WhatsApp fails', async () => {
  api.getWhatsApp.mockRejectedValue(new Error('down'));
  renderPage();
  expect(await screen.findByText('Buying sheet email')).toBeInTheDocument();
  expect(await screen.findByText('Email is not configured.')).toBeInTheDocument();
  expect(screen.getByText(/Scheduled email is switched off on the server/)).toBeInTheDocument();
});

it.each(['viewer', 'analyst'])('does not load or expose buying email settings to %s', async role => {
  auth.role = role;
  renderPage();
  await screen.findByRole('slider', { name: 'Minimum confidence' });
  expect(buying.getSend).not.toHaveBeenCalled();
  expect(screen.queryByText('buyer@example.com')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send test email' })).not.toBeInTheDocument();
});

it('saves only editable email settings', async () => {
  renderPage();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Send the daily buying sheet' }));
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Email send hour' }), '10');
  await userEvent.clear(screen.getByRole('textbox', { name: 'Email recipients' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Email recipients' }), 'one@example.com, two@example.com');
  await userEvent.clear(screen.getByRole('textbox', { name: 'Email timezone' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Email timezone' }), 'Europe/London');
  await userEvent.click(screen.getByRole('button', { name: 'Save email settings' }));
  await waitFor(() => expect(buying.updateSend.mock.calls[0][0]).toEqual({ enabled: true, recipients: ['one@example.com', 'two@example.com'], send_hour: 10, timezone: 'Europe/London' }));
});

it('rejects more than five recipients before saving', async () => {
  renderPage();
  const input = await screen.findByRole('textbox', { name: 'Email recipients' });
  await userEvent.clear(input);
  await userEvent.type(input, Array.from({ length: 6 }, (_, i) => `buyer${i}@example.com`).join(', '));
  await userEvent.click(screen.getByRole('button', { name: 'Save email settings' }));
  expect(await screen.findByText('Add at most 5 email addresses.')).toBeInTheDocument();
  expect(buying.updateSend).not.toHaveBeenCalled();
});

it.each(['unavailable', 'failed', 'ambiguous'])('never labels a %s test email as sent', async state => {
  buying.sendTest.mockResolvedValue({ state });
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Send test email' }));
  expect(await screen.findByText(/Test email was not confirmed sent/)).toBeInTheDocument();
  expect(buying.sendTest).toHaveBeenCalledTimes(1);
});

it('shows partial recipient failure and the last successful date', async () => {
  buying.getSend.mockResolvedValue({ ...emailSettings, config: { ...emailSettings.config, last_attempt_on: '2026-10-30', last_sent_on: '2026-10-29', last_status: { state: 'failed', recipients: [{ recipient: 'buyer@example.com', state: 'failed' }] } } });
  renderPage();
  expect(await screen.findByText('buyer@example.com: Not delivered')).toBeInTheDocument();
  expect(screen.getByText(/Last successful send: 2026-10-29/)).toBeInTheDocument();
});

it('offers a retry for failed email settings', async () => {
  buying.getSend.mockRejectedValue(new Error('down'));
  renderPage();
  expect(await screen.findByRole('button', { name: 'Retry email settings' })).toBeInTheDocument();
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
