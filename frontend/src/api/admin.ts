import { apiClient } from "./client";

export type PlatformRole = "support" | "admin" | "super_admin";

export interface AdminMe {
  user_id: string;
  email: string;
  full_name: string;
  role: PlatformRole;
  permissions: string[];
  mfa_required: boolean;
  mfa_satisfied: boolean;
  environment: string;
  git_sha: string | null;
}

export const adminKeys = {
  me: ["admin", "me"] as const,
};

export const adminApi = {
  me: (signal?: AbortSignal) => apiClient.get<AdminMe>("/admin/me", { signal }).then((r) => r.data),
  recordSignIn: () => apiClient.post<{ recorded_at: string }>("/admin/session").then((r) => r.data),
};
