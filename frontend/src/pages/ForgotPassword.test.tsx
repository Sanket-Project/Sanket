import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { ForgotPasswordPage } from "./ForgotPassword";

it("tells a local user who can reset the password instead of showing a form that cannot work", () => {
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
  expect(
    screen.getByText("Reset links can't be sent from this copy of SANKET — it runs without email sign-in. Ask the person who runs it to set a new password for you."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /send reset link/i })).not.toBeInTheDocument();
  expect(screen.queryByText(/requires firebase/i)).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /back to sign in/i })).toHaveAttribute("href", "/login");
});
