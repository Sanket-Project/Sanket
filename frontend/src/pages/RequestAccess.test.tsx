import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ catalog: vi.fn(), requestAccess: vi.fn() }));
vi.mock("@/api/industry", () => ({ industryApi: { catalog: api.catalog } }));
vi.mock("@/api/leads", () => ({ leadsApi: { requestAccess: api.requestAccess } }));
import { RequestAccessPage } from "./RequestAccess";

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><RequestAccessPage /></MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.catalog.mockResolvedValue({
    fashion: { display_name: "Apparel & Fashion", default_horizon_weeks: 26, audit_level: "standard" },
    pharma: { display_name: "Pharmaceuticals", default_horizon_weeks: 52, audit_level: "gxp" },
  });
  api.requestAccess.mockResolvedValue({ received: true });
});

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/full name/i), "Priya Shah");
  await user.type(screen.getByLabelText(/work email/i), "priya@atelier.example.com");
  await user.type(screen.getByLabelText(/company/i), "Atelier Kora");
  await user.selectOptions(screen.getByLabelText(/^industry$/i), "fashion");
}

it("sends a request using the platform's own industry list", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("option", { name: "Apparel & Fashion" });
  await fill(user);
  await user.type(screen.getByLabelText(/what do you want to plan/i), "Weekly buys");
  await user.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() =>
    expect(api.requestAccess).toHaveBeenCalledWith({
      name: "Priya Shah",
      email: "priya@atelier.example.com",
      company: "Atelier Kora",
      industry: "fashion",
      message: "Weekly buys",
    }),
  );
  expect(await screen.findByRole("heading", { name: "Request received" })).toBeInTheDocument();
  expect(screen.getByText("priya@atelier.example.com")).toBeInTheDocument();
});

it("says so when the industry list cannot load, and never invents one", async () => {
  api.catalog.mockRejectedValueOnce(new Error("down"));
  const user = userEvent.setup();
  renderPage();
  expect(await screen.findByText(/couldn't load the industry list/i)).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Apparel & Fashion" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Send request" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("option", { name: "Apparel & Fashion" })).toBeInTheDocument();
});

it("tells a busy network to wait", async () => {
  api.requestAccess.mockRejectedValueOnce({ response: { status: 429, data: { detail: "Too many" } } });
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("option", { name: "Apparel & Fashion" });
  await fill(user);
  await user.click(screen.getByRole("button", { name: "Send request" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests from this network. Try again in a few minutes.");
});
