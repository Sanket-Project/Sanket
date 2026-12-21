import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ forecast: vi.fn() }));
vi.mock("@/api/locations", () => ({ locationsApi: { forecast: api.forecast } }));
import { LocationForecastView } from "./LocationForecastView";

const renderView = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <LocationForecastView skuId="sku-1" runId="run-1" />
  </QueryClientProvider>,
);

it("shows each location's forecast, the incomplete-split warning and a location filter", async () => {
  api.forecast.mockResolvedValue({ run_id: "run-1", degraded: true, unassigned_share: 0.1,
    locations: [{ location_id: "a", code: "alwal", name: "Alwal", p10: [1, 2], p50: [3, 4], p90: [5, 6] },
      { location_id: "b", code: "boduppal", name: "Boduppal", p10: [2, 3], p50: [4, 5], p90: [6, 7] }], reason: null });
  const user = userEvent.setup();
  renderView();
  expect(await screen.findByRole("rowheader", { name: "Alwal" })).toBeInTheDocument();
  expect(screen.getByRole("rowheader", { name: "Boduppal" })).toBeInTheDocument();
  expect(api.forecast).toHaveBeenCalledWith("sku-1", "run-1");
  expect(screen.getByText("Location split incomplete: 10% of sales have no location")).toBeInTheDocument();
  expect(screen.getByTitle("Likely range 1 to 5 units")).toHaveTextContent("3");
  await user.selectOptions(screen.getByRole("combobox", { name: "Forecast location" }), "boduppal");
  expect(screen.queryByRole("rowheader", { name: "Alwal" })).not.toBeInTheDocument();
  expect(screen.getByRole("rowheader", { name: "Boduppal" })).toBeInTheDocument();
});
