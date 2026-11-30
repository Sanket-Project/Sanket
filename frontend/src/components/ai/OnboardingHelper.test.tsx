import { StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { OnboardingHelper } from "./OnboardingHelper";

const api = vi.hoisted(() => ({ summary: vi.fn() }));
vi.mock("@/api/ai", () => ({ aiApi: api }));
const renderHelper = () => render(<StrictMode><QueryClientProvider client={new QueryClient()}><MemoryRouter><OnboardingHelper /></MemoryRouter></QueryClientProvider></StrictMode>);

beforeEach(() => { api.summary.mockReset(); api.summary.mockResolvedValue({ state: "success", blocks: [] }); });

it("answers the typed connector question once when Ask is pressed", async () => {
  const user = userEvent.setup();
  renderHelper();
  await user.type(screen.getByLabelText("How do I connect a source?"), "How do I connect Shopify?");
  await user.click(screen.getByRole("button", { name: "Ask" }));
  await waitFor(() => expect(api.summary).toHaveBeenCalledWith("onboarding", undefined, "How do I connect Shopify?"));
  expect(api.summary).toHaveBeenCalledTimes(1);
});

it("summarizes the upload separately", async () => {
  const user = userEvent.setup();
  renderHelper();
  await user.click(screen.getByRole("button", { name: "Summarize my upload" }));
  await waitFor(() => expect(api.summary).toHaveBeenCalledWith("onboarding", undefined, undefined));
});
