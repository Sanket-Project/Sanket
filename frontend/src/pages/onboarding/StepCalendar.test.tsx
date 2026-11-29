import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import toast from "react-hot-toast";
import { planningApi } from "@/api/onboarding";
import { StepCalendar } from "./StepCalendar";
import type { StepHandle } from "./types";

const UNSAVED = { horizon_weeks: 26, industry_default_horizon_weeks: 26, service_level: 0.97, review_cadence: "monthly", saved: false };
vi.mock("@/api/onboarding", () => ({ planningApi: { getConfig: vi.fn(), updateConfig: vi.fn() } }));
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }));

const save = vi.fn();
const setup = () => {
  const ref = createRef<StepHandle>();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><StepCalendar ref={ref} thisStep="calendar" nextStep="team" save={save} /></QueryClientProvider>);
  return ref;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(planningApi.getConfig).mockResolvedValue(UNSAVED as never);
});

it("offers only the settings SANKET uses, with the industry's horizon", async () => {
  setup();
  expect(await screen.findByDisplayValue("26")).toBeInTheDocument();
  expect(screen.getByRole("spinbutton", { name: "Service level (%)" })).toHaveValue(97);
  expect(screen.getByRole("combobox", { name: "How often you place orders" })).toHaveValue("monthly");
  for (const gone of ["Fiscal year starts", "Planning period", "Week starts on", "Min. history (weeks)"]) {
    expect(screen.queryByLabelText(gone)).not.toBeInTheDocument();
  }
  expect(screen.getByText("Weeks run Monday to Sunday.")).toBeInTheDocument();
});

it("saves the three settings, service level as a fraction", async () => {
  vi.mocked(planningApi.updateConfig).mockResolvedValue({ ...UNSAVED, saved: true } as never);
  const ref = setup();
  await screen.findByDisplayValue("26");
  let ok: boolean | undefined;
  await act(async () => { ok = await ref.current?.submit(); });
  expect(ok).toBe(true);
  expect(planningApi.updateConfig).toHaveBeenCalledWith({ horizon_weeks: 26, service_level: 0.97, review_cadence: "monthly" });
  expect(save).toHaveBeenCalledWith({ mark_step: "calendar", current_step: "team", step_meta: { horizon_weeks: 26 } });
});

it("says why when saving fails instead of silently staying put", async () => {
  vi.mocked(planningApi.updateConfig).mockRejectedValue(new Error("down"));
  const ref = setup();
  await screen.findByDisplayValue("26");
  let ok: boolean | undefined;
  await act(async () => { ok = await ref.current?.submit(); });
  expect(ok).toBe(false);
  expect(toast.error).toHaveBeenCalled();
});

it("shows why a value is invalid", async () => {
  const ref = setup();
  const horizon = await screen.findByDisplayValue("26") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(horizon, "60");
    horizon.dispatchEvent(new Event("input", { bubbles: true }));
    await ref.current?.submit();
  });
  expect(horizon).toHaveAttribute("aria-invalid", "true");
});
