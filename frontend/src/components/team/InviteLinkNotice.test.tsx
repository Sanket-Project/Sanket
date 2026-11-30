import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { InviteLinkNotice } from "./InviteLinkNotice";

const URL = "http://localhost:5180/accept-invite?token=abc123abc123abc123";

it("shows the one-time link and copies it", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  render(<InviteLinkNotice url={URL} email="jane@atelier.example.com" />);
  expect(screen.getByRole("textbox", { name: "Invite link" })).toHaveValue(URL);
  expect(screen.getByText("This link is shown once. Send it to jane@atelier.example.com.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
  expect(writeText).toHaveBeenCalledWith(URL);
  expect(await screen.findByRole("status")).toHaveTextContent("Copied");
});

it("says so when copying fails", async () => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  render(<InviteLinkNotice url={URL} email="jane@atelier.example.com" />);
  await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Copy failed — select the link and copy it.");
});
