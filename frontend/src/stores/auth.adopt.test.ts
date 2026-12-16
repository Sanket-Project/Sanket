import { expect, it, vi } from "vitest";

vi.mock("@/api/auth", () => ({
  authApi: {
    session: vi.fn().mockResolvedValue({
      user_id: "u", tenant_id: "op", role: "owner", active_industry: "fashion",
      email: "ops@sanket.test", full_name: "Ops",
    }),
  },
}));

import { useAuthStore } from "@/stores/auth";

it("adopts a Firebase user who finished a second-factor sign-in", async () => {
  const user = { getIdToken: vi.fn().mockResolvedValue("mfa-token") };
  const session = await useAuthStore.getState().adoptFirebaseUser(user as never);
  expect(user.getIdToken).toHaveBeenCalledWith(true);
  expect(session.email).toBe("ops@sanket.test");
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
  expect(useAuthStore.getState().accessToken).toBe("mfa-token");
});
