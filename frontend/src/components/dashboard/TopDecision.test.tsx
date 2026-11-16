import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { TopDecision } from "./TopDecision";

const base = {
  image: null, formatMoney: (v: number) => `₹${v}`, buyPlanReady: false, onAccept: vi.fn(), accepting: false,
  readiness: { history: "Loading…", forecast: "Loading…", orders: "Loading…" },
};
const card = (props: Partial<Parameters<typeof TopDecision>[0]>) =>
  render(<MemoryRouter><TopDecision failed={false} pending={false} {...base} {...props} /></MemoryRouter>);

it("says decisions are loading instead of asking for data while they load", () => {
  card({ pending: true });
  expect(screen.getByText("Loading decisions…")).toBeInTheDocument();
  expect(screen.queryByText(/Add sales history and stock/)).not.toBeInTheDocument();
  expect(screen.queryByText(/has not produced an auditable action/)).not.toBeInTheDocument();
});

it("does not claim no action was produced when decisions failed to load", () => {
  card({ failed: true, readiness: { history: "Available", forecast: "Available", orders: "Unavailable" } });
  expect(screen.getByText("Order decisions could not be loaded. Use Refresh brief to retry.")).toBeInTheDocument();
  expect(screen.queryByText(/has not produced an auditable action/)).not.toBeInTheDocument();
});

it("explains that no action was produced only when decisions loaded and none are open", () => {
  card({ readiness: { history: "Available", forecast: "Available", orders: "None open" } });
  expect(screen.getByText(/has not produced an auditable action/)).toBeInTheDocument();
});
