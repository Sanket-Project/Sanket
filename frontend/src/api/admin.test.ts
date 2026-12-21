import { beforeEach, describe, expect, it, vi } from "vitest";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("./client", () => ({ apiClient: { get, post } }));

import { adminApi, adminKeys, classifyAdminError } from "./admin";
import { PERMISSION_TEXT, ROLE_LABEL } from "@/components/admin/labels";

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

it("reads the signed-in operator", async () => {
  get.mockResolvedValue({ data: { role: "support" } });
  await expect(adminApi.me()).resolves.toEqual({ role: "support" });
  expect(get).toHaveBeenCalledWith("/admin/me", { signal: undefined });
  expect(adminKeys.me).toEqual(["admin", "me"]);
});

it("records a console sign-in", async () => {
  post.mockResolvedValue({ data: { recorded_at: "2026-11-28T10:00:00Z" } });
  await expect(adminApi.recordSignIn()).resolves.toEqual({ recorded_at: "2026-11-28T10:00:00Z" });
  expect(post).toHaveBeenCalledWith("/admin/session");
});

it("describes every platform role and permission in plain words", () => {
  expect(ROLE_LABEL).toEqual({ support: "Support", admin: "Admin", super_admin: "Super admin" });
  expect(Object.keys(PERMISSION_TEXT).sort()).toEqual([
    "billing:contract", "billing:write", "data:write", "jobs:write", "platform:read",
    "support:open", "tenants:archive", "tenants:write", "users:write",
  ]);
});

const axiosError = (status: number, data: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data } });

describe("classifyAdminError", () => {
  it("classifies a 503 with its reason", () => {
    expect(
      classifyAdminError(
        axiosError(503, {
          detail: "Platform reads are unavailable",
          reason: "PLATFORM_DATABASE_URL is not configured",
        }),
      ),
    ).toEqual({ kind: "unavailable", reason: "PLATFORM_DATABASE_URL is not configured" });
  });

  it("classifies the support-session 403", () => {
    expect(
      classifyAdminError(
        axiosError(403, { detail: "A support session is required", code: "support_session_required" }),
      ),
    ).toEqual({ kind: "support_session_required" });
  });

  it("classifies the MFA 403 and a 404", () => {
    expect(
      classifyAdminError(axiosError(403, { detail: "MFA", code: "mfa_required" })),
    ).toEqual({ kind: "mfa_required" });
    expect(classifyAdminError(axiosError(404, { detail: "Not Found" }))).toEqual({ kind: "not_found" });
  });

  it("keeps the server's words for anything else, and copes with no response", () => {
    expect(
      classifyAdminError(axiosError(403, { detail: "Your platform role does not allow this", code: "permission_denied" })),
    ).toEqual({ kind: "other", message: "Your platform role does not allow this" });
    expect(classifyAdminError(axiosError(422, { detail: "Support sessions last at most 120 minutes" }))).toEqual({
      kind: "other",
      message: "Support sessions last at most 120 minutes",
    });
    expect(classifyAdminError(axiosError(422, { detail: [{ msg: "too short" }] }))).toEqual({
      kind: "other",
      message: "too short",
    });
    expect(classifyAdminError(new Error("Network Error"))).toEqual({
      kind: "other",
      message: "The server did not answer. Try again in a moment.",
    });
    expect(classifyAdminError(axiosError(503, { detail: "down" }))).toEqual({
      kind: "unavailable",
      reason: "down",
    });
  });
});

describe("read API", () => {
  it("drops undefined params from the customer list query", async () => {
    get.mockResolvedValue({ data: { items: [] } });
    await adminApi.customers({ health: "red", q: undefined, page: undefined });
    expect(get).toHaveBeenCalledWith("/admin/tenants", { params: { health: "red" }, signal: undefined });
  });

  it("calls each console endpoint at its path", async () => {
    get.mockResolvedValue({ data: {} });
    post.mockResolvedValue({ data: {} });
    const id = "t-1";
    const signal = new AbortController().signal;
    await adminApi.overview(signal);
    await adminApi.customer(id);
    await adminApi.customerUsers(id);
    await adminApi.customerData(id);
    await adminApi.customerIntegrations(id);
    await adminApi.customerSignals(id);
    await adminApi.customerAudit(id, { action: "import", page: 2 });
    await adminApi.search("acme");
    await adminApi.notifications();
    await adminApi.health();
    await adminApi.apiMetrics("24h");
    await adminApi.audit({ outcome: "denied", from: undefined });
    await adminApi.activeSupportSession(id);
    await adminApi.dataQuality(id);
    await adminApi.skus(id, { q: "red" });
    await adminApi.imports(id, { page: 1 });
    await adminApi.integrationError(id, "c-1");
    await adminApi.auditEntry(id, 42);
    expect(get.mock.calls.map(([url, options]) => [url, options.params])).toEqual([
      ["/admin/overview", undefined],
      ["/admin/tenants/t-1", undefined],
      ["/admin/tenants/t-1/users", undefined],
      ["/admin/tenants/t-1/data", undefined],
      ["/admin/tenants/t-1/integrations", undefined],
      ["/admin/tenants/t-1/signals", undefined],
      ["/admin/tenants/t-1/audit", { action: "import", page: 2 }],
      ["/admin/search", { q: "acme" }],
      ["/admin/notifications", undefined],
      ["/admin/health", undefined],
      ["/admin/metrics/api", { window: "24h" }],
      ["/admin/audit", { outcome: "denied" }],
      ["/admin/tenants/t-1/support-sessions/active", undefined],
      ["/admin/tenants/t-1/data/quality", undefined],
      ["/admin/tenants/t-1/data/skus", { q: "red" }],
      ["/admin/tenants/t-1/data/imports", { page: 1 }],
      ["/admin/tenants/t-1/integrations/c-1/error", undefined],
      ["/admin/tenants/t-1/audit/42", undefined],
    ]);
    expect(get.mock.calls[0][1].signal).toBe(signal);

    await adminApi.openSupportSession(id, { reason: "Checking the import", duration_minutes: 30 });
    await adminApi.endSupportSession("s-1");
    expect(post.mock.calls).toEqual([
      ["/admin/tenants/t-1/support-sessions", { reason: "Checking the import", duration_minutes: 30 }],
      ["/admin/support-sessions/s-1/end"],
    ]);
  });

  it("builds stable query keys", () => {
    expect(adminKeys.overview).toEqual(["admin", "overview"]);
    expect(adminKeys.customers({ health: "red" })).toEqual(["admin", "customers", { health: "red" }]);
    expect(adminKeys.customer("t-1")).toEqual(["admin", "customer", "t-1"]);
    expect(adminKeys.customerTab("t-1", "audit", { page: 2 })).toEqual([
      "admin", "customer", "t-1", "audit", { page: 2 },
    ]);
    expect(adminKeys.customerTab("t-1", "users")).toEqual(["admin", "customer", "t-1", "users", {}]);
    expect(adminKeys.search("acme")).toEqual(["admin", "search", "acme"]);
    expect(adminKeys.notifications).toEqual(["admin", "notifications"]);
    expect(adminKeys.health).toEqual(["admin", "health"]);
    expect(adminKeys.audit({ page: 1 })).toEqual(["admin", "audit", { page: 1 }]);
    expect(adminKeys.support("t-1")).toEqual(["admin", "customer", "t-1", "support"]);
  });
});
