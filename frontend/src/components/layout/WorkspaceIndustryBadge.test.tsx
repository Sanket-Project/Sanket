import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { industryApi } from "@/api/industry";
import { WorkspaceIndustryBadge } from "@/components/layout/WorkspaceIndustryBadge";
import { useAuthStore } from "@/stores/auth";

vi.mock("@/api/industry", () => ({
  industryApi: { workspace: vi.fn() },
}));

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );

/**
 * The header used to carry an industry switcher whose dropdown listed all five
 * industries by name. Two problems: it let an authenticated user change
 * industry, and it named industries their workspace has nothing to do with.
 */
describe("WorkspaceIndustryBadge", () => {
  const signIn = (industry: "fashion" | "pharma") =>
    useAuthStore.setState({
      ready: true,
      isAuthenticated: true,
      industry,
      role: "owner",
      email: "owner@example.com",
      fullName: "Owner",
      userId: "u",
      tenantId: "t",
    });

  beforeEach(() => {
    useAuthStore.setState({ industry: null, isAuthenticated: false });
    vi.mocked(industryApi.workspace).mockResolvedValue({ name: "Swecha Apparel Pvt Ltd" });
  });

  it("shows the company name under the industry", async () => {
    signIn("fashion");
    render(<WorkspaceIndustryBadge />);
    expect(await screen.findByText("Swecha Apparel Pvt Ltd")).toBeInTheDocument();
  });

  it("shows the industry alone when the company name cannot be loaded", async () => {
    vi.mocked(industryApi.workspace).mockRejectedValue(new Error("down"));
    signIn("fashion");
    render(<WorkspaceIndustryBadge />);
    expect(screen.getByText("Fashion & Apparel")).toBeInTheDocument();
    expect(screen.queryByText("Swecha Apparel Pvt Ltd")).toBeNull();
  });

  it("names the workspace's own industry", () => {
    signIn("pharma");
    render(<WorkspaceIndustryBadge />);
    expect(screen.getByText("Pharmaceuticals")).toBeInTheDocument();
  });

  it("does not name any other industry", () => {
    signIn("fashion");
    render(<WorkspaceIndustryBadge />);
    expect(screen.getByText("Fashion & Apparel")).toBeInTheDocument();
    for (const other of [
      "Pharmaceuticals",
      "Consumer Electronics",
      "Agrocenter",
      "Tools & Hardware",
    ]) {
      expect(screen.queryByText(other)).toBeNull();
    }
  });

  it("offers no control that could change the industry", () => {
    signIn("fashion");
    render(<WorkspaceIndustryBadge />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/switch/i)).toBeNull();
  });
});
