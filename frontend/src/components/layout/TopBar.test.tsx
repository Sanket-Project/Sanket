import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ role: "owner", logout: vi.fn(), decodeToken: () => ({ name: "Test Owner", email: "owner@example.test" }) }) }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));
vi.mock("@/hooks/useIndustryContext", () => ({ useIndustryContext: () => ({ data: {} }) }));
vi.mock("@/api/industry", () => ({ industryApi: { workspace: vi.fn().mockResolvedValue({ name: "Test Apparel" }) } }));
vi.mock("@/api/shortageAlerts", () => ({ shortageAlertsApi: { list: vi.fn().mockResolvedValue([{ id: "alert-1", title: "Low stock", message: "Review stock", severity: "warning", fired_at: new Date().toISOString() }]) } }));
vi.mock("@/api/decisions", () => ({ decisionsApi: { list: vi.fn().mockResolvedValue({ decisions: [] }) } }));
import { TopBar } from "./TopBar";
import { useTheme } from "@/stores/theme";

beforeEach(() => { localStorage.clear(); document.documentElement.classList.remove("dark"); useTheme.setState({ dark: false }); });
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TopBar /></MemoryRouter></QueryClientProvider>);

it("places workspace identity in the header and keeps personal controls inside profile", async () => {
  mount();
  expect(await within(screen.getByRole("banner")).findByText("Test Apparel")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Open notifications" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Switch to dark mode" })).not.toBeInTheDocument();
  const profile = screen.getByRole("button", { name: "Open profile menu" });
  expect(await within(profile).findByText(/1 active notification/)).toBeInTheDocument();
  fireEvent.click(profile);
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(document.documentElement).toHaveClass("dark");
  expect(localStorage.getItem("sanket.theme")).toBe("dark");
  fireEvent.click(screen.getByRole("button", { name: /Open notifications/ }));
  expect(await screen.findByText("Low stock")).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByText("Low stock")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Open notifications/ })).toHaveFocus();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(profile).toHaveFocus();
  expect(profile).toHaveAttribute("aria-expanded", "false");
});

it("closes profile and notifications when an alert link is selected", async () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Open profile menu" }));
  fireEvent.click(screen.getByRole("button", { name: /Open notifications/ }));
  fireEvent.click(await screen.findByRole("link", { name: /Low stock/ }));
  expect(screen.getByRole("button", { name: "Open profile menu" })).toHaveAttribute("aria-expanded", "false");
});

it("shows the company once, with its initials, where the search box used to be", async () => {
  mount();
  const company = await screen.findByRole("group", { name: "Company" });
  expect(within(company).getByText("Test Apparel")).toBeInTheDocument();
  expect(within(company).getByText("TA")).toBeInTheDocument();
  expect(screen.getAllByText("Test Apparel")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Search or jump to" })).not.toBeInTheDocument();
});

it("centres the company in its own slot, apart from the controls on the right", async () => {
  mount();
  const company = await screen.findByRole("group", { name: "Company" });
  expect(company.parentElement).toHaveClass("justify-center");
  expect(company.parentElement).not.toContainElement(screen.getByRole("button", { name: "Open profile menu" }));
});

it("builds the breadcrumb trail from the navigation config", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/workspace/alerts"]}><TopBar /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole("link", { name: "Inventory" })).toHaveAttribute("href", "/workspace/inventory");
  expect(screen.getByText("Shortage alerts")).toBeInTheDocument();
});

it("keeps sign out inside the profile menu", () => {
  mount();
  expect(screen.queryByRole("button", { name: /Sign out/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open profile menu" }));
  expect(screen.getByRole("button", { name: /Sign out/ })).toBeInTheDocument();
});
