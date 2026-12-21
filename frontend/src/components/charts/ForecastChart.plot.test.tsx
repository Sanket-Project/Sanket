import { cloneElement, type ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForecastChart } from "./ForecastChart";

vi.mock("recharts", async importOriginal => ({
  ...await importOriginal<typeof import("recharts")>(),
  ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 700, height: 300 } as object),
}));

const rows = [{ sku_id: "a", forecast_date: "2026-10-26", p10: 8, p50: 10, p90: 12 }, { sku_id: "a", forecast_date: "2026-11-02", p10: 9, p50: 11, p90: 13 }];
const history = [{ date: "2026-10-12", actual: 6 }, { date: "2026-10-19", actual: 7 }];

describe("ForecastChart plot", () => {
  beforeEach(() => localStorage.clear());
  it("marks past and estimate on the plot", () => {
    const { container } = render(<ForecastChart rows={rows} history={history} />);
    expect(container.querySelector("[data-chart-type]")).toHaveTextContent("Past");
    expect(container.querySelector("[data-chart-type]")).toHaveTextContent("Estimate");
  });
  it("draws no past and estimate marker without history", () => {
    const { container } = render(<ForecastChart rows={rows} />);
    expect(container.querySelector("[data-chart-type]")).not.toHaveTextContent("Past");
  });
  it("swaps the shaded band for thin range lines in bar view", () => {
    const { container } = render(<ForecastChart rows={rows} history={history} />);
    expect(container.querySelector(".recharts-area")).not.toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Forecast chart type" }), { target: { value: "bar" } });
    expect(container.querySelector(".recharts-area")).toBeNull();
    expect(container.querySelector(".recharts-errorBars")).not.toBeNull();
    expect(screen.getByText(/thin lines show/)).toBeVisible();
  });
  it("calls the range an estimate, not what is likely", () => {
    render(<ForecastChart rows={rows} />);
    expect(screen.getByText(/the model's estimate range/)).toBeVisible();
  });
  it("keys the range as a line in bar view and a shaded block otherwise", () => {
    render(<ForecastChart rows={rows} history={history} />);
    const swatch = () => screen.getByText("Model estimate range").querySelector("span");
    expect(swatch()).toHaveClass("h-3");
    fireEvent.change(screen.getByRole("combobox", { name: "Forecast chart type" }), { target: { value: "bar" } });
    expect(swatch()).toHaveClass("w-px");
  });
});
