import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/layout/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("@/components/layout/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/components/layout/ScrollManager", () => ({ ScrollManager: () => null }));
vi.mock("@/components/onboarding/SetupBanner", () => ({ SetupBanner: () => null }));
vi.mock("@/components/auth/SubscriptionGate", () => ({ SubscriptionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/components/ai/DataChat", () => ({ DataChat: () => <div data-testid="global-chat" /> }));
vi.mock("@/api/products", () => ({ catalogApi: { search: vi.fn() } }));

import { AppShell } from "@/components/layout/AppShell";

const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/workspace" element={<AppShell />}>
        <Route index element={<p>Dashboard page</p>} />
        <Route path="inventory" element={<p>Inventory page</p>} />
      </Route>
    </Routes>
  </MemoryRouter>,
);

describe("AppShell chat bar", () => {
  it("is offered on pages that have no assistant of their own", () => {
    at("/workspace/inventory");
    expect(screen.getByText("Inventory page")).toBeInTheDocument();
    expect(screen.getByTestId("global-chat")).toBeInTheDocument();
  });

  it("keeps the dashboard focused on its planning cards without a chat bar", () => {
    at("/workspace");
    expect(screen.getByText("Dashboard page")).toBeInTheDocument();
    expect(screen.queryByTestId("global-chat")).not.toBeInTheDocument();
  });
});

describe("AppShell surface", () => {
  it("paints the static app wash behind the shell and mounts quick actions", () => {
    at("/workspace/inventory");
    expect(document.querySelector(".app-wash")).toHaveAttribute("aria-hidden", "true");
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByRole("dialog", { name: "Quick actions" })).toBeInTheDocument();
  });
});
