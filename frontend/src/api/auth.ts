import { apiClient } from "@/api/client";
import type {
  AuthConfig,
  DevLoginResponse,
  IndustryCode,
  LoginRequest,
  SandboxSessionResponse,
  SessionInfo,
  SignUpRequest,
  UserRole,
} from "@/types/api";

export interface GoogleSignUpRequest {
  id_token: string;
  workspace_slug: string;
  name: string;
  /** The new workspace's single industry — required, exactly as for signup. */
  industry: IndustryCode;
}

/** What an invitee is about to join (POST /auth/invite-preview). */
export interface InvitePreview {
  workspace_name: string;
  industry: IndustryCode;
  industry_label: string;
  role: UserRole;
  email: string;
  invited_by_name: string | null;
  expires_at: string;
}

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

  /** Register a new user and tenant context (email/password signup). */
  signUp: (body: SignUpRequest) =>
    apiClient.post<{ status: string; user_id: string; tenant_id: string }>("/auth/signup", body).then((r) => r.data),

  /**
   * Provision a new SANKET tenant + user for a first-time Google sign-in.
   * Verifies the Firebase ID token server-side — no password involved.
   * Returns a SessionInfo on success (201).
   */
  googleSignup: (body: GoogleSignUpRequest) =>
    apiClient.post<SessionInfo>("/auth/google-signup", body, { timeout: 60000 }).then((r) => r.data),

  /** Public: look at an invitation before redeeming it. Reads only. */
  invitePreview: (token: string) =>
    apiClient.post<InvitePreview>("/auth/invite-preview", { token }).then((r) => r.data),

  /**
   * Redeem a workspace invitation.
   *
   * Sends only what the invitee supplies. Workspace, role and industry all come
   * from the invite record server-side — a client that could name its own role
   * would be a privilege-escalation path.
   */
  acceptInvite: (body: { token: string; name: string; password: string }) =>
    apiClient
      .post<SessionInfo & { tenant_slug: string }>("/auth/accept-invite", body)
      .then((r) => r.data),

  logout: () => apiClient.post("/auth/logout").then((r) => r.data),
};
