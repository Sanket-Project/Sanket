import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KpiTrendCard } from "@/components/sales/KpiTrendCard";

const card = (props: Partial<Parameters<typeof KpiTrendCard>[0]> = {}) =>
  render(<KpiTrendCard label="Items sold" value="40,821" changeLabel="vs previous period" {...props} />);

describe("KpiTrendCard", () => {
  it("names the card by its label and shows the value", () => {
    card();
    expect(screen.getByRole("group", { name: "Items sold" })).toHaveTextContent("40,821");
  });

  it("reads a rise out loud, not just by arrow and colour", () => {
    card({ change: 0.087 });
    expect(screen.getByRole("group", { name: "Items sold" })).toHaveTextContent("Up 8.7% vs previous period");
  });

  it("reads a fall as a fall", () => {
    card({ change: -0.015, changeLabel: "vs last month" });
    expect(screen.getByRole("group", { name: "Items sold" })).toHaveTextContent("Down 1.5% vs last month");
  });

  it("says nothing changed rather than showing a zero arrow", () => {
    card({ change: 0 });
    expect(screen.getByRole("group", { name: "Items sold" })).toHaveTextContent("No change vs previous period");
  });

  it("says why there is no comparison instead of inventing one", () => {
    card({ change: null, unavailable: "No earlier sales to compare" });
    const group = screen.getByRole("group", { name: "Items sold" });
    expect(group).toHaveTextContent("No earlier sales to compare");
    expect(group).not.toHaveTextContent("vs previous period");
  });

  it("keeps comparison text without an unexplained sparkline", () => {
    const { rerender } = card({ points: [4, 9, 6] });
    expect(screen.queryByTestId("sparkline")).not.toBeInTheDocument();
    rerender(<KpiTrendCard label="Items sold" value="40,821" changeLabel="vs previous period" points={[4]} />);
    expect(screen.queryByTestId("sparkline")).not.toBeInTheDocument();
    rerender(<KpiTrendCard label="Items sold" value="40,821" changeLabel="vs previous period" />);
    expect(screen.queryByTestId("sparkline")).not.toBeInTheDocument();
  });

  it("shows an extra note such as mixed currencies under the value", () => {
    card({ note: "Mixed currencies · shown separately" });
    expect(screen.getByText("Mixed currencies · shown separately")).toBeInTheDocument();
  });
});

it("shows its icon in a tinted square", () => {
  const { container } = card({ icon: <span data-testid="icon" /> });
  expect(container.firstChild).toHaveClass("metric-card");
  expect(screen.getByTestId("icon").parentElement).toHaveClass("tone-soft", "tone-icon");
});
