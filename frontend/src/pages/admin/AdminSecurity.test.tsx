import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  firebase: { enabled: true },
  // Firebase restores the signed-in user from browser storage after the page
  // loads; until authStateReady() resolves, currentUser is null.
  auth: {
    currentUser: { email: "ops@sanket.test" } as { email: string } | null,
    authStateReady: () => Promise.resolve(),
  },
  enrolled: [] as { factorId: string }[],
  enroll: vi.fn(),
  generateSecret: vi.fn(),
  assertionForEnrollment: vi.fn().mockReturnValue("enrol-assertion"),
}));

vi.mock("@/lib/firebase", () => ({
  get firebaseEnabled() { return mocks.firebase.enabled; },
  get firebaseAuth() { return mocks.firebase.enabled ? mocks.auth : null; },
}));
vi.mock("firebase/auth", () => ({
  multiFactor: () => ({ enrolledFactors: mocks.enrolled, getSession: vi.fn().mockResolvedValue("mfa-session"), enroll: mocks.enroll }),
  TotpMultiFactorGenerator: { FACTOR_ID: "totp", generateSecret: mocks.generateSecret, assertionForEnrollment: mocks.assertionForEnrollment },
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: (select: (s: object) => unknown) => select({ logout: vi.fn() }) }));

import type { AdminMe } from "@/api/admin";
import { AdminPrincipalContext } from "@/components/admin/principal";
import { AdminSecurityPage } from "./AdminSecurity";

const operator: AdminMe = { user_id: "u", email: "ops@sanket.test", full_name: "Ops", role: "admin" as const, permissions: [],
  mfa_required: true, mfa_satisfied: false, environment: "production", git_sha: null };

function renderPage(principal = operator) {
  render(
    <MemoryRouter>
      <AdminPrincipalContext.Provider value={principal}><AdminSecurityPage /></AdminPrincipalContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.firebase.enabled = true;
  mocks.auth.currentUser = { email: "ops@sanket.test" };
  mocks.auth.authStateReady = () => Promise.resolve();
  mocks.enrolled = [];
  mocks.enroll.mockReset().mockResolvedValue(undefined);
  mocks.generateSecret.mockReset().mockResolvedValue({
    secretKey: "JBSWY3DPEHPK3PXP",
    generateQrCodeUrl: () => "otpauth://totp/SANKET%20Platform:ops@sanket.test?secret=JBSWY3DPEHPK3PXP",
  });
});

it("says MFA is unavailable on a dev-login stack", () => {
  mocks.firebase.enabled = false;
  renderPage({ ...operator, mfa_required: false, mfa_satisfied: true, environment: "development" });
  expect(screen.getByText("Two-step sign-in is not available on this stack")).toBeInTheDocument();
});

it("enrols an authenticator app with a typed secret, no QR library", async () => {
  renderPage();
  await userEvent.click(screen.getByRole("button", { name: "Set up an authenticator app" }));
  expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeInTheDocument();
  expect(screen.getByText(/otpauth:\/\/totp\//)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/^6-digit code from your authenticator app/), "654321");
  await userEvent.click(screen.getByRole("button", { name: "Turn on two-step sign-in" }));
  expect(mocks.assertionForEnrollment).toHaveBeenCalledWith(expect.objectContaining({ secretKey: "JBSWY3DPEHPK3PXP" }), "654321");
  expect(mocks.enroll).toHaveBeenCalledWith("enrol-assertion", "Authenticator app");
  // Astryx buttons carry their own hidden status region, so find the message by text.
  expect(await screen.findByText(/Sign out and sign in again/)).toHaveAttribute("role", "status");
});

it("waits for Firebase to restore the operator instead of calling it a dev-login stack", async () => {
  let restore = () => {};
  mocks.auth.currentUser = null;
  mocks.auth.authStateReady = () => new Promise<void>((resolve) => { restore = resolve; });
  renderPage();
  expect(screen.queryByText("Two-step sign-in is not available on this stack")).not.toBeInTheDocument();
  mocks.auth.currentUser = { email: "ops@sanket.test" };
  restore();
  expect(await screen.findByRole("button", { name: "Set up an authenticator app" })).toBeInTheDocument();
});

it("asks for a fresh sign-in when Firebase has no signed-in operator", async () => {
  mocks.auth.currentUser = null;
  renderPage();
  expect(await screen.findByText("Sign in again to manage two-step sign-in")).toBeInTheDocument();
  expect(screen.queryByText("Two-step sign-in is not available on this stack")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out and sign in again" })).toBeInTheDocument();
});

it("lets the phone fill the set-up code and shows a number pad", async () => {
  renderPage();
  await userEvent.click(screen.getByRole("button", { name: "Set up an authenticator app" }));
  const field = await screen.findByLabelText(/^6-digit code from your authenticator app/);
  expect(field).toHaveAttribute("autocomplete", "one-time-code");
  expect(field).toHaveAttribute("inputmode", "numeric");
});

it("tells an enrolled operator to sign in again with their code", () => {
  mocks.enrolled = [{ factorId: "totp" }];
  renderPage();
  expect(screen.getByText("Two-step sign-in is on")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out and sign in with your code" })).toBeInTheDocument();
});

it("lists what the role can do on the security page", () => {
  renderPage({ ...operator, role: "support", permissions: ["platform:read", "support:open"] });
  expect(screen.getByRole("heading", { name: "What your role can do" })).toBeInTheDocument();
  expect(screen.getByText("See every customer's directory, counts and health")).toBeInTheDocument();
  expect(screen.queryByText("Archive and unarchive workspaces")).not.toBeInTheDocument();
});
