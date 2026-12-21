import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import toast from "react-hot-toast";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage, getServerErrorMessage } from "@/utils/errors";

const baseURL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

// Deduplicate toasts: prevent the same error firing multiple times within 3s
// (e.g. 3 parallel queries all failing = only 1 toast shown)
const _toastShownAt: Record<string, number> = {};
function dedupeToast(key: string, message: string) {
  const now = Date.now();
  if (_toastShownAt[key] && now - _toastShownAt[key] < 3000) return;
  _toastShownAt[key] = now;
  toast.error(message);
}

export const apiClient = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
  timeout: 60000,
});

// NOTE: there is intentionally no direct ML-service client. All forecast
// requests go through the SANKET backend (`/forecasts/*`), which authenticates
// the user, derives tenant_id server-side, and proxies to the internal ML
// service with a service token. The browser must never reach the ML service.

apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  // getToken() returns a freshly auto-refreshed Firebase ID token (or the dev
  // token in fallback mode). Don't overwrite an Authorization header a caller
  // set explicitly (e.g. the /auth/session bootstrap call).
  if (!config.headers.Authorization) {
    const token = await useAuthStore.getState().getToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  // No X-Industry-Code. A workspace is scoped to one industry, which the server
  // reads from the verified token; sending it from the client would only ever
  // agree with the server or be refused, and the header is what industry
  // switching used to ride on.
  return config;
});

let isRefreshing = false;
let pending: Array<(t: string | null) => void> = [];

apiClient.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    // A request the caller cancelled (TanStack Query aborting a superseded poll,
    // a closed panel, leaving the page) never reached a verdict from the server.
    // Reporting it as "backend unreachable" was the Release Admin false alarm.
    if (axios.isCancel(error)) return Promise.reject(error);
    const original = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };
    if (!error.response) {
      // No response can mean a true network failure OR a client-side timeout
      // (axios aborts long requests). Distinguish them so a slow forecast isn't
      // mislabelled as the backend being down.
      if (error.code === "ECONNABORTED" || /timeout/i.test(error.message)) {
        dedupeToast(
          "timeout",
          "Request timed out — the server is taking longer than expected",
        );
      } else {
        dedupeToast("network", "Network error — backend unreachable");
      }
      return Promise.reject(error);
    }
    const status = error.response.status;
    const isAuthEndpoint = (original.url ?? "").startsWith("/auth/");
    // The platform console shows its own refusals (support session, MFA, role) and its own
    // "unavailable" reason in place; a global toast on top would repeat them, every minute
    // for the notifications poll.
    const isConsole = /^\/admin(\/|$)/.test(original.url ?? "");

    // The member was deactivated or removed: a fresh token will not help, and
    // "Session expired" would send them round in circles. Say what happened
    // and sign out.
    const code = (error.response.data as { code?: unknown } | undefined)?.code;
    if (status === 401 && code === "access_removed") {
      await useAuthStore.getState().logout();
      dedupeToast(
        "access_removed",
        getErrorMessage(error, "Your access to this workspace has been removed."),
      );
      return Promise.reject(error);
    }

    if (status === 401 && !original._retry && !isAuthEndpoint) {
      original._retry = true;
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pending.push((token) => {
            if (token) {
              original.headers!.Authorization = `Bearer ${token}`;
              resolve(apiClient(original));
            } else {
              reject(error);
            }
          });
        });
      }
      isRefreshing = true;
      try {
        // Firebase mode: force a token refresh and retry once. Dev mode:
        // refresh() returns null → fall through to sign-out.
        const refreshed = await useAuthStore.getState().refresh();
        pending.forEach((cb) => cb(refreshed));
        pending = [];
        if (refreshed) {
          original.headers!.Authorization = `Bearer ${refreshed}`;
          return apiClient(original);
        }
        await useAuthStore.getState().logout();
        toast.error("Session expired — please sign in again");
      } catch {
        pending.forEach((cb) => cb(null));
        pending = [];
        await useAuthStore.getState().logout();
        toast.error("Session expired — please sign in again");
      } finally {
        isRefreshing = false;
      }
    }

    if (isConsole && (status === 403 || status === 503)) {
      // shown by the console page that asked
    } else if (status >= 500) {
      dedupeToast("server_error", getServerErrorMessage(error));
    } else if (status === 400) {
      // Bad request (e.g. file-import validation failures) has no other
      // handler in the app, so without this branch these errors fail
      // completely silently — the caller's local catch swallows them on
      // the assumption this interceptor surfaces a toast. See getErrorMessage
      // for why FastAPI's `detail` payload needs safe extraction here.
      dedupeToast("bad_request", getErrorMessage(error, "Request failed"));
    } else if (status === 403) {
      dedupeToast("forbidden", "You do not have permission for that action");
    } else if (status === 404) {
      // surfaces inline in components, not as global toast
    } else if (status === 409) {
      toast.error(getErrorMessage(error, "Conflict"));
    }
    // 422 (validation) errors surface inline in the component that made the
    // call (see getErrorMessage usages) rather than as a global toast here.

    return Promise.reject(error);
  },
);
