import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { WeekdayActivity } from "./WeekdayActivity";
import { ConfidenceGauge } from "./ConfidenceGauge";

it("shows every weekday value without hovering, including zero and missing days", () => {
  render(<WeekdayActivity series={{ current_bucket: "2026-10-30", series: [
    { bucket: "2026-10-26", units_sold: 0 }, { bucket: "2026-10-27", units_sold: 12 },
  ] }} loading={false} failed={false} onRetry={() => {}} />);
  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(7);
  expect(within(rows[0]).getByText("0")).toBeVisible();
  expect(within(rows[1]).getByText("12")).toBeVisible();
  expect(within(rows[2]).getByText("No records")).toBeVisible();
  expect(screen.getByText("Items sold per day · average")).toBeVisible();
});

it("describes readiness as data quality with a simple scored bar, never accuracy", () => {
  const view = render(<MemoryRouter><ConfidenceGauge score={35} band="Low" pending={false} failed={false} /></MemoryRouter>);
  const field = screen.getByRole("group", { name: "Data readiness" });
  expect(within(field).getByRole("meter", { name: "Data readiness score" })).toHaveAttribute("aria-valuenow", "35");
  expect(within(field).getByText(/does not measure forecast accuracy/)).toBeVisible();
  view.rerender(<MemoryRouter><ConfidenceGauge score={null} band={null} pending={false} failed={true} /></MemoryRouter>);
  expect(screen.queryByRole("meter")).not.toBeInTheDocument();
  expect(screen.getByText("Unavailable")).toBeVisible();
});

it("keeps zero readiness and missing-score explanations in the reusable readiness card", () => {
  const view = render(<MemoryRouter><ConfidenceGauge score={0} band="Low" pending={false} failed={false} /></MemoryRouter>);
  expect(screen.getByText("0 / 100")).toBeVisible();
  expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "0");
  view.rerender(<MemoryRouter><ConfidenceGauge score={null} band={null} pending={false} failed={false} reason="No completed forecast run" /></MemoryRouter>);
  expect(screen.getByText("Not scored")).toBeVisible();
  expect(screen.getByText("No completed forecast run")).toBeVisible();
  expect(screen.queryByRole("meter")).not.toBeInTheDocument();
});
