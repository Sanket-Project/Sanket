import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/firebase", () => ({ firebaseEnabled: true, firebaseAuth: {} }));
vi.mock("firebase/auth", () => ({ sendPasswordResetEmail: send }));
import { ForgotPasswordPage } from "./ForgotPassword";

async function submit(email = "jane@atelier.example.com") {
  const user = userEvent.setup();
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  await user.type(screen.getByLabelText(/email address/i), email);
  await user.click(screen.getByRole("button", { name: /send reset link/i }));
}

beforeEach(() => {
  send.mockReset();
});

it("sends the reset link", async () => {
  send.mockResolvedValue(undefined);
  await submit();
  expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
  expect(send).toHaveBeenCalledWith({}, "jane@atelier.example.com");
});

it("does not reveal whether an address has an account", async () => {
  send.mockRejectedValue({ code: "auth/user-not-found", message: "Firebase: Error (auth/user-not-found)." });
  await submit();
  expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
});

it("explains errors in plain words, never Firebase's", async () => {
  send.mockRejectedValue({ code: "auth/too-many-requests", message: "Firebase: Error (auth/too-many-requests)." });
  await submit();
  expect(await screen.findByText("Too many attempts. Try again later.")).toBeInTheDocument();
  expect(screen.queryByText(/firebase:/i)).not.toBeInTheDocument();
});

it("falls back to a plain message for anything unexpected", async () => {
  send.mockRejectedValue({ code: "auth/internal-error", message: "Firebase: boom" });
  await submit();
  expect(await screen.findByText("We couldn't send the reset email. Please try again.")).toBeInTheDocument();
});
