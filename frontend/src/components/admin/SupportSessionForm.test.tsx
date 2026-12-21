import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { openSupportSession } = vi.hoisted(() => ({ openSupportSession: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, openSupportSession } };
});

import { SupportSessionForm } from "./SupportSessionForm";
import { renderAdmin } from "./testUtils";

const TENANT = "11111111-1111-4111-8111-111111111111";
const REASON = "Customer reported missing SKUs after import";

function renderForm(onOpened = vi.fn()) {
  renderAdmin(<SupportSessionForm tenantId={TENANT} workspaceName="Acme Apparel" onOpened={onOpened} />);
  return { onOpened };
}

beforeEach(() => {
  openSupportSession.mockReset();
});

it("keeps submit disabled until the reason has 10 characters", async () => {
  renderForm();
  const reason = screen.getByLabelText(/Why do you need to see this customer's data\?/);
  expect(screen.getByText("The customer sees this reason in their own audit log.")).toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "Open support session" });
  // Astryx keeps a disabled button focusable and marks it with aria-disabled.
  expect(submit).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(submit);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await userEvent.type(reason, "too short");
  expect(submit).toHaveAttribute("aria-disabled", "true");
  await userEvent.type(reason, "!");
  expect(submit).not.toHaveAttribute("aria-disabled", "true");

  await userEvent.clear(reason);
  await userEvent.type(reason, "          x");
  expect(submit).toHaveAttribute("aria-disabled", "true"); // spaces are not a reason
});

it("confirms before opening and sends the reason and length", async () => {
  const session = { session_id: "s1", tenant_id: TENANT, reason: REASON, expires_at: "2026-12-21T11:00:00Z" };
  openSupportSession.mockResolvedValue(session);
  const { onOpened } = renderForm();

  await userEvent.type(screen.getByLabelText(/Why do you need/), `  ${REASON}  `);
  await userEvent.click(screen.getByRole("button", { name: "Open support session" }));

  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByText(
      "You will see Acme Apparel's SKUs, sales, imports, error messages and audit values for 60 minutes. This is recorded in both audit logs.",
    ),
  ).toBeInTheDocument();
  expect(openSupportSession).not.toHaveBeenCalled();

  await userEvent.click(within(dialog).getByRole("button", { name: "Open session" }));
  expect(openSupportSession).toHaveBeenCalledWith(TENANT, { reason: REASON, duration_minutes: 60 });
  await vi.waitFor(() => expect(onOpened).toHaveBeenCalledWith(session));
});

it("offers 15, 30, 60 and 120 minutes and sends the choice", async () => {
  openSupportSession.mockResolvedValue({ session_id: "s1", tenant_id: TENANT, reason: REASON, expires_at: "2026-12-21T11:00:00Z" });
  renderForm();
  await userEvent.click(screen.getByRole("combobox", { name: "Session length" }));
  const options = screen.getAllByRole("option").map((o) => o.textContent);
  expect(options).toEqual(["15 minutes", "30 minutes", "60 minutes", "120 minutes"]);

  await userEvent.click(screen.getByRole("option", { name: "15 minutes" }));
  await userEvent.type(screen.getByLabelText(/Why do you need/), REASON);
  await userEvent.click(screen.getByRole("button", { name: "Open support session" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/for 15 minutes\./)).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Open session" }));
  expect(openSupportSession).toHaveBeenCalledWith(TENANT, { reason: REASON, duration_minutes: 15 });
});

it("does nothing when the confirmation is cancelled", async () => {
  renderForm();
  await userEvent.type(screen.getByLabelText(/Why do you need/), REASON);
  await userEvent.click(screen.getByRole("button", { name: "Open support session" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(openSupportSession).not.toHaveBeenCalled();
});

it("says why opening failed", async () => {
  openSupportSession.mockRejectedValue(
    Object.assign(new Error("403"), {
      isAxiosError: true,
      response: { status: 403, data: { detail: "Your role cannot open support sessions", code: "permission_denied" } },
    }),
  );
  renderForm();
  await userEvent.type(screen.getByLabelText(/Why do you need/), REASON);
  await userEvent.click(screen.getByRole("button", { name: "Open support session" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Open session" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your role cannot open support sessions");
});
