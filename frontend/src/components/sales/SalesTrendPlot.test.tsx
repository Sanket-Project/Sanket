import { cloneElement, type ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SalesTrendPlot } from "./SalesTrendPlot";

vi.mock("recharts", async importOriginal => ({
  ...await importOriginal<typeof import("recharts")>(),
  ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 700, height: 320 } as object),
}));

const points = [
  { key: "2026-07-01", value: 100 }, { key: "2026-08-01", value: 300 }, { key: "2026-09-01", value: 200 },
];
const plot = (over: Partial<Parameters<typeof SalesTrendPlot>[0]> = {}) => render(<SalesTrendPlot chartType="line" points={points} partial={null} height={320}
  seriesLabel="Sales before returns" ariaLabel="line chart" formatValue={value => `₹${value}`} formatAxisValue={value => `₹${value}`}
  formatTick={value => value.slice(5, 7)} formatDate={value => value} {...over} />);

describe("SalesTrendPlot", () => {
  it("labels the average, highest and lowest on the plot", () => {
    const { container } = plot();
    expect(container).toHaveTextContent("Average ₹200");
    expect(container).toHaveTextContent("Highest ₹300");
    expect(container).toHaveTextContent("Lowest ₹100");
  });
  it("shows the unfinished period as so far and keeps it out of the average", () => {
    const { container } = plot({ partial: { key: "2026-10-01", value: 900 } });
    expect(container).toHaveTextContent("So far");
    expect(container).toHaveTextContent("Average ₹200");
    expect(container).toHaveTextContent("Highest ₹300");
  });
  it("writes values on bars when they fit", () => {
    const { container } = plot({ chartType: "bar" });
    expect(container.querySelector(".recharts-label-list")).toHaveTextContent("₹300");
  });
  it("leaves bar values out when there are too many bars", () => {
    const many = Array.from({ length: 13 }, (_, index) => ({ key: `2026-01-${String(index + 1).padStart(2, "0")}`, value: index + 1 }));
    const { container } = plot({ chartType: "bar", points: many });
    expect(container.querySelector(".recharts-label-list")).toBeNull();
  });
  it("backs the average label so it stays readable over bars", () => {
    const { container } = plot({ chartType: "bar" });
    expect(container.querySelector("[data-average-label] rect")).not.toBeNull();
  });
  it("names the chart for assistive technology", () => {
    plot();
    expect(screen.getByRole("img", { name: "line chart" })).toBeInTheDocument();
  });
});
