import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/layout/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("@/components/layout/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/components/layout/ScrollManager", () => ({ ScrollManager: () => null }));
vi.mock("@/components/onboarding/SetupBanner", () => ({ SetupBanner: () => null }));
vi.mock("@/components/auth/SubscriptionGate", () => ({ SubscriptionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/components/ai/DataChat", () => ({ DataChat: () => <div data-testid="global-chat" /> }));
vi.mock("@/components/ai/AssistantLauncher", () => ({ AssistantLauncher: () => <div data-testid="assistant-launcher" /> }));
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

describe("AppShell assistant", () => {
  it.each(["/workspace/inventory", "/workspace"])("offers the floating assistant, not a chat bar above the page (%s)", (path) => {
    at(path);
    expect(screen.getByTestId("assistant-launcher")).toBeInTheDocument();
    expect(screen.queryByTestId("global-chat")).not.toBeInTheDocument();
  });

  it("leaves room under the page so the floating button never covers its last controls", () => {
    at("/workspace/inventory");
    expect(screen.getByRole("main")).toHaveClass("pb-24");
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
