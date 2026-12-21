import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { customerSignals } = vi.hoisted(() => ({ customerSignals: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, customerSignals } };
});

import { renderAdmin } from "@/components/admin/testUtils";
import { signals, TENANT_ID } from "./fixtures";
import { SignalsTab } from "./SignalsTab";

beforeEach(() => {
  customerSignals.mockReset();
});

it("counts signals by type and status, with the total, last 30 days and last arrival", async () => {
  customerSignals.mockResolvedValue(signals());
  renderAdmin(<SignalsTab tenantId={TENANT_ID} />);
  const table = await screen.findByRole("region", { name: "Signals by type and status" });
  const promotion = within(table).getByRole("row", { name: /promotion/i });
  expect(within(promotion).getByText("9")).toBeInTheDocument();
  expect(within(promotion).getByText("3")).toBeInTheDocument();
  const stockout = within(table).getByRole("row", { name: /stockout/i });
  expect(within(stockout).getByText("2")).toBeInTheDocument();
  expect(within(stockout).getByText("0")).toBeInTheDocument();
  expect(screen.getByText("14")).toBeInTheDocument();
  expect(screen.getByText("5")).toBeInTheDocument();
  expect(screen.getByText("15 Dec 2026, 08:00 UTC")).toBeInTheDocument();
});

it("shows None yet for a customer with no data", async () => {
  customerSignals.mockResolvedValue(signals({ total: 0, last_30d: 0, last_arrival_at: null, by_type: [] }));
  renderAdmin(<SignalsTab tenantId={TENANT_ID} />);
  const region = await screen.findByRole("region", { name: "Signals by type and status" });
  expect(within(region).getByText("None yet")).toBeInTheDocument();
  expect(screen.getAllByText("None yet")).toHaveLength(2); // the table, and the last arrival
});
