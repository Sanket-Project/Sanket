import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getConfig: vi.fn(), updateConfig: vi.fn() }));
vi.mock("@/api/onboarding", () => ({ planningApi: api }));
import { PlanningCard } from "./PlanningCard";

const CONFIG = { horizon_weeks: 26, industry_default_horizon_weeks: 26, service_level: 0.97, review_cadence: "monthly", saved: false };
const renderCard = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanningCard /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.getConfig.mockResolvedValue(CONFIG);
  api.updateConfig.mockResolvedValue({ ...CONFIG, service_level: 0.95, saved: true });
});

it("edits the planning settings after onboarding", async () => {
  const user = userEvent.setup();
  renderCard();
  const level = await screen.findByRole("spinbutton", { name: "Service level (%)" });
  await user.clear(level);
  await user.type(level, "95");
  await user.click(screen.getByRole("button", { name: "Save planning settings" }));
  await waitFor(() => expect(api.updateConfig).toHaveBeenCalledWith({ horizon_weeks: 26, service_level: 0.95, review_cadence: "monthly" }));
});

it("tells people the defaults are what ordering already uses", async () => {
  renderCard();
  expect(await screen.findByText("Not saved yet — these are the values ordering uses today.")).toBeInTheDocument();
});
