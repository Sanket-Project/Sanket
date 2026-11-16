import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useRouteIntent } from "./useRouteIntent";

function Probe({ ready, onIntent }: { ready: boolean; onIntent: (value: string) => void }) {
  useRouteIntent<string>("openConnector", onIntent, ready);
  return <p data-testid="state">{JSON.stringify(useLocation().state)}</p>;
}
const at = (ready: boolean, onIntent: (value: string) => void) => (
  <MemoryRouter initialEntries={[{ pathname: "/workspace/integrations", state: { openConnector: "csv_upload" } }]}>
    <Routes><Route path="*" element={<Probe ready={ready} onIntent={onIntent} />} /></Routes>
  </MemoryRouter>
);

it("runs once with the value, then clears the router state", async () => {
  const onIntent = vi.fn();
  render(at(true, onIntent));
  await waitFor(() => expect(onIntent).toHaveBeenCalledWith("csv_upload"));
  expect(onIntent).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("state")).toHaveTextContent("null");
});

it("waits until the page says it is ready", async () => {
  const onIntent = vi.fn();
  const view = render(at(false, onIntent));
  expect(onIntent).not.toHaveBeenCalled();
  view.rerender(at(true, onIntent));
  await waitFor(() => expect(onIntent).toHaveBeenCalledTimes(1));
});
