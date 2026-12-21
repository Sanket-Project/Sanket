import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { BoardCard } from "@/api/forecastBoard";
import { SkuCard } from "./SkuCard";

const card = (over: Partial<BoardCard> = {}): BoardCard => ({
  sku_id: "s1", sku_code: "KRT-BLK-M", product_name: "Cotton kurta", variant: "Black M", group: "good",
  speed: { units_per_week: 28, units_90: 360, faster_than_pct: 85 }, trend_pct: 12,
  history: [{ week: "2026-10-19", units: 24 }, { week: "2026-10-26", units: 0 }],
  forecast: [{ week: "2026-11-02", p10: 20, p50: 30, p90: 41 }, { week: "2026-11-09", p10: 22, p50: 33, p90: 44 }],
  cover_days: 9,
  advice: { state: "act", kind: "purchase_order", text: "Order 140 units this week", note: "Stock lasts 9 days, supplier takes 14", urgency: "high", more_actions: 0, decision_id: "d" },
  ...over,
});

it("shows the name, code, trend, advice and reason", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  expect(screen.getByRole("article", { name: "Cotton kurta, Black M" })).toBeInTheDocument();
  expect(screen.getByText("KRT-BLK-M")).toBeInTheDocument();
  expect(screen.getByTestId("sku-trend")).toHaveTextContent("↑up 12%vs prior 4 wks");
  expect(screen.getByText("Order 140 units this week")).toBeInTheDocument();
  expect(screen.getByText("Stock lasts 9 days, supplier takes 14")).toBeInTheDocument();
});

it("opens the explanation for this card", () => {
  const onWhy = vi.fn();
  const item = card();
  render(<SkuCard card={item} onWhy={onWhy} />);
  fireEvent.click(screen.getByRole("button", { name: "Why this advice? Cotton kurta, Black M" }));
  expect(onWhy).toHaveBeenCalledWith(item);
});

it("says when there is no trend to show and counts further actions", () => {
  render(<SkuCard card={card({ trend_pct: null, advice: { ...card().advice, more_actions: 2 } })} onWhy={() => {}} />);
  expect(screen.getByText("No trend yet")).toBeInTheDocument();
  expect(screen.getByText("+2 more actions")).toBeInTheDocument();
});

it("describes the chart in words, keeps zero weeks and shows a range", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  const chart = screen.getByRole("img", { name: "Sold 0 units last week. Expected about 30 units next." });
  expect(chart.querySelector('[data-series="past"]')?.getAttribute("points")?.split(" ")).toHaveLength(2);
  expect(chart.querySelector('[data-series="forecast"]')).toBeInTheDocument();
  expect(chart.querySelector('[data-series="range"]')).toBeInTheDocument();
});

it("shows a card with no chart data honestly", () => {
  render(<SkuCard card={card({ history: [], forecast: [] })} onWhy={() => {}} />);
  expect(screen.getByText("No sales or forecast yet")).toBeInTheDocument();
});

it("shows the week under the pointer", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  const chart = screen.getByRole("img");
  chart.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
  fireEvent.mouseMove(chart, { clientX: 300 });
  expect(screen.getByText("Week of 9 Nov · about 33 units")).toBeInTheDocument();
});

it("sums past and expected sales in one plain line", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  const summary = screen.getByTestId("sku-summary");
  expect(summary).toHaveTextContent("Last 2 wks24 sold");
  expect(summary).toHaveTextContent("Next 2 wks~63 expected");
});

it("colours the trend by direction and says what it compares", () => {
  const { rerender } = render(<SkuCard card={card()} onWhy={() => {}} />);
  expect(screen.getByTestId("sku-trend")).toHaveAttribute("data-tone", "up");
  expect(screen.getByTestId("sku-trend")).toHaveTextContent("vs prior 4 wks");
  rerender(<SkuCard card={card({ trend_pct: -100 })} onWhy={() => {}} />);
  expect(screen.getByTestId("sku-trend")).toHaveAttribute("data-tone", "down");
  rerender(<SkuCard card={card({ trend_pct: 0 })} onWhy={() => {}} />);
  expect(screen.getByTestId("sku-trend")).toHaveAttribute("data-tone", "flat");
});

it("marks now, joins past to forecast and shows the scale", () => {
  render(<SkuCard card={card()} onWhy={() => {}} />);
  const chart = screen.getByRole("img");
  expect(chart.querySelector('[data-series="now"]')).toBeInTheDocument();
  expect(chart.querySelector('[data-series="bridge"]')).toBeInTheDocument();
  expect(chart.querySelector('[data-series="past-area"]')).toBeInTheDocument();
  expect(screen.getByText("44/wk")).toBeInTheDocument();
});
