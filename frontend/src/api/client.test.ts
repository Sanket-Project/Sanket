import axios, { AxiosError, type AxiosAdapter } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("react-hot-toast", () => ({ default: { error: toastError, success: vi.fn() } }));

import { apiClient } from "./client";

// A request that never reaches the server: the adapter rejects the way axios does.
const failWith = (error: unknown): AxiosAdapter => () => Promise.reject(error);

describe("apiClient response errors", () => {
  let clock = Date.UTC(2026, 0, 1);
  beforeEach(() => {
    toastError.mockClear();
    // The client drops a repeat of the same toast within 3 s; start each test a minute later.
    clock += 60_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(clock);
  });

  it("stays silent when the caller cancelled the request", async () => {
    // Release Admin passes TanStack Query's abort signal; a cancelled poll is not an outage.
    await expect(apiClient.get("/release-admin/overview", { adapter: failWith(new axios.CanceledError()) })).rejects.toBeTruthy();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("still reports a request that got no response at all", async () => {
    await expect(apiClient.get("/anything", { adapter: failWith(new AxiosError("Network Error", "ERR_NETWORK")) })).rejects.toBeTruthy();
    expect(toastError).toHaveBeenCalledWith("Network error — backend unreachable");
  });
});

describe("apiClient platform console errors", () => {
  const withStatus = (status: number, data: unknown): AxiosAdapter => (config) =>
    Promise.reject(
      new AxiosError(`HTTP ${status}`, "ERR_BAD_RESPONSE", config, undefined, {
        status, statusText: "", headers: {}, config, data,
      }),
    );
  beforeEach(() => {
    toastError.mockClear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 5, 1) + Math.floor(Math.random() * 1e9));
  });

  it("leaves a console 503 to the console's own unavailable state", async () => {
    const url = "/admin/overview";
    const unavailable = { detail: "unavailable", reason: "PLATFORM_DATABASE_URL is not configured" };
    await expect(apiClient.get(url, { adapter: withStatus(503, unavailable) })).rejects.toBeTruthy();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("leaves a console 403 to the console's own prompts", async () => {
    const url = "/admin/tenants/t-1/skus";
    const refused = { detail: "A support session is required", code: "support_session_required" };
    await expect(apiClient.get(url, { adapter: withStatus(403, refused) })).rejects.toBeTruthy();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("still toasts a 403 from the customer app", async () => {
    const url = "/skus";
    await expect(apiClient.get(url, { adapter: withStatus(403, { detail: "no" }) })).rejects.toBeTruthy();
    expect(toastError).toHaveBeenCalledWith("You do not have permission for that action");
  });
});

describe("apiClient removed member", () => {
  it("signs out and says access was removed, without trying to refresh", async () => {
    const { useAuthStore } = await import("@/stores/auth");
    const logout = vi.fn().mockResolvedValue(undefined);
    const refresh = vi.fn().mockResolvedValue("new-token");
    useAuthStore.setState({ logout, refresh } as never);
    const removed = new AxiosError("Unauthorized", "ERR_BAD_REQUEST", { url: "/skus", headers: {} } as never, undefined, {
      status: 401,
      statusText: "Unauthorized",
      headers: {},
      config: {} as never,
      data: { detail: "Your access to this workspace has been removed.", code: "access_removed" },
    });

    await expect(apiClient.get("/skus", { adapter: failWith(removed) })).rejects.toBeTruthy();

    expect(refresh).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith("Your access to this workspace has been removed.");
    expect(toastError).not.toHaveBeenCalledWith("Session expired — please sign in again");
  });
});
