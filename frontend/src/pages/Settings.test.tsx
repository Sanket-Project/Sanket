import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { industryApi } from "@/api/industry";
import { useAuthStore } from "@/stores/auth";
import { LegacyReleaseAdminRedirect, SettingsPage } from "./Settings";

vi.mock("@/api/industry", () => ({ industryApi: { context: vi.fn() } }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/components/settings/FocusProfileCard", () => ({ FocusProfileCard: () => null }));
vi.mock("@/components/settings/NetworkCard", () => ({ NetworkCard: () => <p>Network panel</p> }));
vi.mock("@/components/ai/AISettings", () => ({ AISettings: () => null }));
vi.mock("@/components/ai/CommunicationPreferences", () => ({ CommunicationPreferences: () => null }));
vi.mock("@/pages/ReleaseAdmin", () => ({ ReleaseAdminConsole: () => <p>Release console</p> }));
vi.mock("@/components/settings/TeamPanel", () => ({ TeamPanel: () => <p>Team panel</p> }));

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

it("holds Release admin in an Administration tab for owners and admins", async () => {
  for (const role of ["owner", "admin"] as const) {
    useAuthStore.setState({ role });
    const view = renderAt("/workspace/settings");
    await userEvent.click(screen.getByRole("tab", { name: "Administration" }));
    expect(await screen.findByText("Release console")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "search" })).toHaveTextContent("?tab=admin");
    view.unmount();
  }
});

it.each(["analyst", "viewer", "api_service"] as const)("hides the Administration tab from a %s, even when the URL asks for it", (role) => {
  useAuthStore.setState({ role });
  renderAt("/workspace/settings?tab=admin");
  expect(screen.queryByRole("tab", { name: "Administration" })).not.toBeInTheDocument();
  expect(screen.queryByText("Release console")).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Profile" })).toHaveAttribute("aria-selected", "true");
});

it("keeps the console's view in the URL and drops it when leaving the tab", async () => {
  renderAt("/workspace/settings?tab=admin&view=jobs");
  expect(await screen.findByText("Release console")).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "search" })).toHaveTextContent("?tab=admin&view=jobs");
  await userEvent.click(screen.getByRole("tab", { name: "Network" }));
  expect(screen.getByRole("status", { name: "search" })).toHaveTextContent(/^\?tab=network$/);
});

it("sends old Release admin links to the Administration tab, keeping the view", () => {
  render(
    <MemoryRouter initialEntries={["/workspace/admin?view=models"]}>
      <Routes>
        <Route path="/workspace/admin" element={<LegacyReleaseAdminRedirect />} />
        <Route path="/workspace/settings" element={<Search />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByRole("status", { name: "search" })).toHaveTextContent("?tab=admin&view=models");
});

it.each(["profile", "workspace", "industry", "notifications"])("lays the %s cards out across the page width", (tab) => {
  vi.mocked(industryApi.context).mockReturnValue(new Promise(() => {}));
  const { container } = renderAt(`/workspace/settings?tab=${tab}`);
  // The page itself is not capped (the header's own description keeps its reading width).
  expect(container.firstElementChild).not.toHaveClass("max-w-3xl");
  // One column on small screens, two from the lg breakpoint, cards aligned to the top.
  expect(screen.getByRole("tabpanel").firstElementChild).toHaveClass("grid", "grid-cols-1", "items-start", "gap-4", "lg:grid-cols-2");
});

it("shows a Team tab to owners and admins only", () => {
  for (const role of ["owner", "admin"] as const) {
    useAuthStore.setState({ role });
    const view = renderAt("/workspace/settings?tab=team");
    expect(screen.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
    view.unmount();
  }
  for (const role of ["analyst", "viewer"] as const) {
    useAuthStore.setState({ role });
    const view = renderAt("/workspace/settings?tab=team");
    expect(screen.queryByRole("tab", { name: "Team" })).not.toBeInTheDocument();
    view.unmount();
  }
});
