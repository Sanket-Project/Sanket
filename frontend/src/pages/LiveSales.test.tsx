// src/pages/LiveSales.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const live = vi.hoisted(() => vi.fn());
vi.mock("@/api/integrations", () => ({ integrationsApi: { shopifyLive: live } }));
const ws = vi.hoisted(() => ({ isConnected: false }));
vi.mock("@/hooks/useWebSocket", () => ({ useWebSocket: () => ({ isConnected: ws.isConnected, subscribe: () => () => {} }) }));
import { LiveSalesPage } from "./LiveSales";

beforeEach(() => { ws.isConnected = false; });

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><LiveSalesPage /></MemoryRouter></QueryClientProvider>);

it("shows a retryable error instead of loading forever when the feed fails", async () => {
  live.mockRejectedValue(new Error("offline"));
  renderPage();
  expect(await screen.findByRole("button", { name: "Retry live sales" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Live Sales" })).toBeInTheDocument();
});

it("labels today's figures as recorded and keeps an observed zero", async () => {
  live.mockResolvedValue({ connected: true, today_units: 0, today_revenue: 0, today_orders: 0, last_sale_at: null, sparkline_hourly: [0, 0], recent: [] });
  renderPage();
  expect(await screen.findByText("Units sold today")).toBeInTheDocument();
  expect(screen.getAllByText("Recorded").length).toBe(4);
  expect(screen.getByText("No sale recorded yet today")).toBeInTheDocument();
});

it("asks to connect a store when none is connected", async () => {
  live.mockResolvedValue({ connected: false, today_units: 0, today_revenue: 0, today_orders: 0, sparkline_hourly: [], recent: [] });
  renderPage();
  expect(await screen.findByRole("link", { name: /Connect Shopify/ })).toHaveAttribute("href", "/workspace/integrations");
});

it("never says Live without a connected store", async () => {
  ws.isConnected = true;
  live.mockResolvedValue({ connected: false, today_units: 0, today_revenue: 0, today_orders: 0, sparkline_hourly: [], recent: [] });
  renderPage();
  expect(await screen.findByText("Not connected")).toBeInTheDocument();
  expect(screen.queryByText("Live")).not.toBeInTheDocument();
});

it("says Live only with a store and an open connection", async () => {
  ws.isConnected = true;
  live.mockResolvedValue({ connected: true, today_units: 0, today_revenue: 0, today_orders: 0, last_sale_at: null, sparkline_hourly: [0, 0], recent: [] });
  renderPage();
  expect(await screen.findByText("Live")).toBeInTheDocument();
});

it("says how often it checks when the connection is down", async () => {
  live.mockResolvedValue({ connected: true, today_units: 0, today_revenue: 0, today_orders: 0, last_sale_at: null, sparkline_hourly: [0, 0], recent: [] });
  renderPage();
  expect(await screen.findByText("Checking every 30 s")).toBeInTheDocument();
});
