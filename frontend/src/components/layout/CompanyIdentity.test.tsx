import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { industryApi } from "@/api/industry";
import { CompanyIdentity } from "@/components/layout/CompanyIdentity";

vi.mock("@/api/industry", () => ({ industryApi: { workspace: vi.fn() } }));

const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CompanyIdentity />
  </QueryClientProvider>,
);

// Braces matter: Vitest would run a returned mock as the teardown function.
beforeEach(() => { vi.mocked(industryApi.workspace).mockReset(); });

it("takes initials from the first two words of the company name", async () => {
  vi.mocked(industryApi.workspace).mockResolvedValue({ name: "  swecha   apparel Pvt Ltd" });
  mount();
  expect(await screen.findByText("SA")).toBeInTheDocument();
});

it("shows nothing, not a placeholder, when the company name cannot be loaded", async () => {
  vi.mocked(industryApi.workspace).mockRejectedValue(new Error("down"));
  const { container } = mount();
  await waitFor(() => expect(industryApi.workspace).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
