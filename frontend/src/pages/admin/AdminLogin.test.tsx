import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  login: vi.fn(), adopt: vi.fn(), me: vi.fn(), record: vi.fn(),
  resolveSignIn: vi.fn(), assertionForSignIn: vi.fn().mockReturnValue("assertion"),
  firebase: { enabled: false },
}));

vi.mock("@/lib/firebase", () => ({
  get firebaseEnabled() { return mocks.firebase.enabled; },
  get firebaseAuth() { return mocks.firebase.enabled ? {} : null; },
}));
vi.mock("firebase/auth", () => ({
  getMultiFactorResolver: () => ({ hints: [{ factorId: "totp", uid: "hint-1" }], resolveSignIn: mocks.resolveSignIn }),
  TotpMultiFactorGenerator: { FACTOR_ID: "totp", assertionForSignIn: mocks.assertionForSignIn },
}));
vi.mock("firebase/app", () => ({
  FirebaseError: class FirebaseError extends Error { constructor(public code: string, message?: string) { super(message || code); } },
}));
vi.mock("@/api/admin", () => ({ adminApi: { me: mocks.me, recordSignIn: mocks.record } }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: { getState: () => ({ login: mocks.login, adoptFirebaseUser: mocks.adopt }) },
}));

import { FirebaseError } from "firebase/app";
import { AdminLoginPage } from "./AdminLogin";

const operator = { mfa_required: false, mfa_satisfied: true };

function renderLogin() {
  render(
    <MemoryRouter initialEntries={["/admin/login"]}>
      <Routes>
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin" element={<p>console home</p>} />
        <Route path="/admin/security" element={<p>security page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submitPassword() {
  await userEvent.type(screen.getByLabelText(/^Email/), "ops@sanket.test");
  await userEvent.type(screen.getByLabelText(/^Password/), "OperatorPass123!");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => typeof m === "function" && "mockReset" in m && m.mockReset());
  mocks.assertionForSignIn.mockReturnValue("assertion");
  mocks.firebase.enabled = false;
});

it("marks itself as the internal console", () => {
  renderLogin();
  expect(screen.getByText("INTERNAL · PLATFORM CONSOLE")).toBeInTheDocument();
});

it("signs in with dev-login to the operator workspace and records the sign-in", async () => {
  mocks.login.mockResolvedValue({});
  mocks.me.mockResolvedValue(operator);
  mocks.record.mockResolvedValue({});
  renderLogin();
  await submitPassword();
  expect(await screen.findByText("console home")).toBeInTheDocument();
  expect(mocks.login).toHaveBeenCalledWith({ email: "ops@sanket.test", password: "OperatorPass123!", tenant_slug: "sanket-platform" });
  expect(mocks.record).toHaveBeenCalled();
});

it("asks for the authenticator code when Firebase needs a second factor", async () => {
  mocks.firebase.enabled = true;
  mocks.login.mockRejectedValue(new FirebaseError("auth/multi-factor-auth-required", ""));
  mocks.resolveSignIn.mockResolvedValue({ user: { uid: "fb" } });
  mocks.adopt.mockResolvedValue({});
  mocks.me.mockResolvedValue(operator);
  mocks.record.mockResolvedValue({});
  renderLogin();
  await submitPassword();
  await userEvent.type(await screen.findByLabelText(/^6-digit code from your authenticator app/), "123456");
  await userEvent.click(screen.getByRole("button", { name: "Verify code" }));
  expect(await screen.findByText("console home")).toBeInTheDocument();
  expect(mocks.assertionForSignIn).toHaveBeenCalledWith("hint-1", "123456");
  expect(mocks.adopt).toHaveBeenCalledWith({ uid: "fb" });
});

it("lets the phone fill the sign-in code and shows a number pad", async () => {
  mocks.firebase.enabled = true;
  mocks.login.mockRejectedValue(new FirebaseError("auth/multi-factor-auth-required", ""));
  renderLogin();
  await submitPassword();
  const field = await screen.findByLabelText(/^6-digit code from your authenticator app/);
  expect(field).toHaveAttribute("autocomplete", "one-time-code");
  expect(field).toHaveAttribute("inputmode", "numeric");
});

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status, data: {} } });
}

it("explains a wrong password without revealing whether the account exists", async () => {
  mocks.login.mockRejectedValue(httpError(401));
  renderLogin();
  await submitPassword();
  expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
});

// Review finding: every failure used to read as a wrong password, which hid a
// refused email address during the M1 live check and would send an operator
// into the lockout when the server is simply down.
it.each([
  ["the server cannot be reached", () => new Error("Network Error"), "Couldn't reach the server. Check your connection, then try again."],
  ["the server fails", () => httpError(503), "The server had a problem. Try again in a moment."],
  ["there were too many attempts", () => httpError(429), "Too many attempts. Wait a few minutes, then try again."],
  ["Firebase counts too many attempts", () => new FirebaseError("auth/too-many-requests", ""), "Too many attempts. Wait a few minutes, then try again."],
  ["the email address is refused", () => httpError(422), "That email address can't sign in here. Use your staff email."],
  ["Firebase rejects the password", () => new FirebaseError("auth/invalid-credential", ""), "Email or password is incorrect."],
])("says what went wrong when %s", async (_case, makeError, message) => {
  mocks.login.mockRejectedValue(makeError());
  renderLogin();
  await submitPassword();
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
});
