import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  firebase: { enabled: true },
  enrolled: [] as { factorId: string }[],
  enroll: vi.fn(),
  generateSecret: vi.fn(),
  assertionForEnrollment: vi.fn().mockReturnValue("enrol-assertion"),
}));

vi.mock("@/lib/firebase", () => ({
  get firebaseEnabled() { return mocks.firebase.enabled; },
  get firebaseAuth() { return mocks.firebase.enabled ? { currentUser: { email: "ops@sanket.test" } } : null; },
}));
vi.mock("firebase/auth", () => ({
  multiFactor: () => ({ enrolledFactors: mocks.enrolled, getSession: vi.fn().mockResolvedValue("mfa-session"), enroll: mocks.enroll }),
  TotpMultiFactorGenerator: { FACTOR_ID: "totp", generateSecret: mocks.generateSecret, assertionForEnrollment: mocks.assertionForEnrollment },
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: (select: (s: object) => unknown) => select({ logout: vi.fn() }) }));

import { AdminPrincipalContext } from "@/components/admin/principal";
import { AdminSecurityPage } from "./AdminSecurity";

const operator = { user_id: "u", email: "ops@sanket.test", full_name: "Ops", role: "admin" as const, permissions: [],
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

it("tells an enrolled operator to sign in again with their code", () => {
  mocks.enrolled = [{ factorId: "totp" }];
  renderPage();
  expect(screen.getByText("Two-step sign-in is on")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out and sign in with your code" })).toBeInTheDocument();
});
