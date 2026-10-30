import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ForgotPasswordPage } from "./ForgotPassword";
import { ResetPasswordPage } from "./ResetPassword";

vi.mock("@/lib/firebase", () => ({ firebaseAuth: {}, firebaseEnabled: true }));
vi.mock("firebase/auth", () => ({ sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined) }));

it("shows the brand wordmark, not a letter", () => {
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  expect(screen.getByRole("img", { name: "Sanket — Supply Chain & Forecasting" })).toBeInTheDocument();
  expect(screen.queryByText("P")).not.toBeInTheDocument();
});

it("announces a sent reset email as a status, not an alert", async () => {
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  await userEvent.type(screen.getByLabelText("Email address"), "a@b.co");
  await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Check your email");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("explains an invalid reset link", () => {
  render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPasswordPage /></MemoryRouter>);
  expect(screen.getByRole("alert")).toHaveTextContent("Invalid reset link");
  expect(screen.getByRole("link", { name: "Request a new link" })).toBeInTheDocument();
});

it.each(["ForgotPassword", "ResetPassword", "Login"])("%s carries no glass, orbs or raw colours", (page) => {
  const source = readFileSync(`src/pages/${page}.tsx`, "utf8").replace(/const GoogleIcon[\s\S]*?\n\);\n/, "");
  expect(source).not.toMatch(/glass|#[0-9a-fA-F]{6}|cyan-|yellow-|blur-3xl/);
});
