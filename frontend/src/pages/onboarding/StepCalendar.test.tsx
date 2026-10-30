import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import toast from "react-hot-toast";
import { planningApi } from "@/api/onboarding";
import { StepCalendar } from "./StepCalendar";
import type { StepHandle } from "./types";

vi.mock("@/api/onboarding", () => ({ planningApi: { getConfig: vi.fn().mockResolvedValue(null), updateConfig: vi.fn() } }));
vi.mock("@/api/industry", () => ({ industryApi: { profile: vi.fn().mockResolvedValue({ effective_horizon: 16 }) } }));
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }));

const save = vi.fn();
const setup = () => {
  const ref = createRef<StepHandle>();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><StepCalendar ref={ref} thisStep="calendar" nextStep="team" save={save} /></QueryClientProvider>);
  return ref;
};

beforeEach(() => vi.clearAllMocks());

it("labels every control", async () => {
  setup();
  for (const name of ["Fiscal year starts", "Planning period", "Week starts on", "Review cadence"]) expect(screen.getByRole("combobox", { name })).toBeInTheDocument();
  for (const name of ["Forecast horizon (weeks)", "Min. history (weeks)", "Service level"]) expect(screen.getByRole("spinbutton", { name })).toBeInTheDocument();
  expect(await screen.findByDisplayValue("16")).toBeInTheDocument();
});

it("says why when saving fails instead of silently staying put", async () => {
  vi.mocked(planningApi.updateConfig).mockRejectedValue(new Error("down"));
  const ref = setup();
  await screen.findByDisplayValue("16");
  let ok: boolean | undefined;
  await act(async () => { ok = await ref.current?.submit(); });
  expect(ok).toBe(false);
  expect(toast.error).toHaveBeenCalled();
});

it("shows why a value is invalid", async () => {
  const ref = setup();
  const horizon = await screen.findByDisplayValue("16") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(horizon, "500");
    horizon.dispatchEvent(new Event("input", { bubbles: true }));
    await ref.current?.submit();
  });
  expect(horizon).toHaveAttribute("aria-invalid", "true");
});
