import { apiClient } from "@/api/client";
import type {
  AuthConfig,
  DevLoginResponse,
  LoginRequest,
  SandboxSessionResponse,
  SessionInfo,
  SignUpRequest,
} from "@/types/api";

export const authApi = {
  /** Public: which auth mode the backend is running (Firebase vs dev fallback). */
  config: () => apiClient.get<AuthConfig>("/auth/config").then((r) => r.data),

  /** Exchange a verified bearer token for the user's tenant context. */
  session: (token: string) =>
    apiClient
      .post<SessionInfo>("/auth/session", null, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 60000,
      })
      .then((r) => r.data),

  /** Local dev-only login (returns a short-lived dev token). */
  devLogin: (body: LoginRequest) =>
    apiClient.post<DevLoginResponse>("/auth/dev-login", body).then((r) => r.data),

  /** Start the shared public demo session (auth happens server-side). */
  sandboxSession: () =>
    apiClient
      .post<SandboxSessionResponse>("/auth/sandbox-session", null, { timeout: 60000 })
      .then((r) => r.data),

  /** Register a new user and tenant context. */
  signUp: (body: SignUpRequest) =>
    apiClient.post<{ status: string; user_id: string; tenant_id: string }>("/auth/signup", body).then((r) => r.data),

  logout: () => apiClient.post("/auth/logout").then((r) => r.data),
};