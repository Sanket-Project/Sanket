import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { industryApi } from "@/api/industry";
import { useAuthStore } from "@/stores/auth";
import { SettingsPage } from "./Settings";

vi.mock("@/api/industry", () => ({ industryApi: { context: vi.fn() } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/components/settings/FocusProfileCard", () => ({ FocusProfileCard: () => null }));
vi.mock("@/components/settings/NetworkCard", () => ({ NetworkCard: () => <p>Network panel</p> }));
vi.mock("@/components/ai/AISettings", () => ({ AISettings: () => null }));
vi.mock("@/components/ai/CommunicationPreferences", () => ({ CommunicationPreferences: () => null }));

const Search = () => <output aria-label="search">{useLocation().search}</output>;
const renderAt = (entry: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[entry]}><SettingsPage /><Search /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  useAuthStore.setState({ email: "owner@test.dev", role: "owner", tenantId: "t1", userId: "u1", industry: "fashion" });
});

it("keeps the tab in the URL using the kit tabs", async () => {
  renderAt("/workspace/settings");
  expect(screen.getByRole("tablist", { name: "Settings sections" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Profile" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(screen.getByRole("tab", { name: "Network" }));
  expect(screen.getByText("Network panel")).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "search" })).toHaveTextContent("?tab=network");
});

it("opens the tab named in the URL", () => {
  renderAt("/workspace/settings?tab=network");
  expect(screen.getByRole("tab", { name: "Network" })).toHaveAttribute("aria-selected", "true");
});

it("says notification preferences stay in this browser and promises nothing", () => {
  renderAt("/workspace/settings?tab=notifications");
  expect(screen.getByText(/Saved in this browser/)).toBeInTheDocument();
  expect(screen.queryByText(/Coming soon/)).not.toBeInTheDocument();
});

it("shows a failed industry context with a retry instead of a blank panel", async () => {
  vi.mocked(industryApi.context).mockRejectedValue(new Error("down"));
  renderAt("/workspace/settings?tab=industry");
  expect(await screen.findByRole("button", { name: "Retry industry" })).toBeInTheDocument();
});

it("keeps selecting a section with the arrow keys", async () => {
  renderAt("/workspace/settings");
  screen.getByRole("tab", { name: "Profile" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Workspace" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tab", { name: "Workspace" })).toHaveFocus();
});
