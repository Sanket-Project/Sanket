import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ChartTypeSelect } from "./ChartTypeSelect";
import { useChartType, TREND_TYPES } from "./useChartType";

function Chart({ id = "test" }: { id?: string }) {
  const [type, setType] = useChartType(id, TREND_TYPES, "line");
  return <ChartTypeSelect label={id} value={type} onChange={setType} types={TREND_TYPES} />;
}
beforeEach(() => localStorage.clear());
it("remembers each chart independently and synchronizes matching controls", () => {
  const view = render(<><Chart /><Chart /><Chart id="other" /></>);
  fireEvent.change(screen.getAllByRole("combobox", { name: "test" })[0], { target: { value: "bar" } });
  expect(screen.getAllByRole("combobox", { name: "test" })[1]).toHaveValue("bar");
  expect(screen.getByRole("combobox", { name: "other" })).toHaveValue("line");
  view.unmount();
  render(<Chart />);
  expect(screen.getByRole("combobox")).toHaveValue("bar");
});
it("ignores a saved chart type that does not fit the data", () => {
  localStorage.setItem("sanket.chart.test", "pie");
  render(<Chart />);
  expect(screen.getByRole("combobox")).toHaveValue("line");
  expect(screen.queryByRole("option", { name: "Pie" })).not.toBeInTheDocument();
});
it("still changes chart when storage is blocked", () => {
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  try {
    render(<Chart id="blocked" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "area" } });
    expect(screen.getByRole("combobox")).toHaveValue("area");
  } finally { read.mockRestore(); write.mockRestore(); }
});

it("keeps a new choice when storage can be read but cannot be written", () => {
  localStorage.setItem("sanket.chart.full", "line");
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota exceeded"); });
  try {
    render(<Chart id="full" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "bar" } });
    expect(screen.getByRole("combobox")).toHaveValue("bar");
  } finally { write.mockRestore(); }
});
