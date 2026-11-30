import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { AssumptionsPanel } from "./AssumptionsPanel";

// Number fields clamp on every keystroke, so set whole values directly.
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => window.localStorage.clear());

const renderPanel = () => render(<AssumptionsPanel basePath={[100, 100, 100, 100]} horizonWeeks={4} industry="fashion" />);

it("starts empty and says so", () => {
  renderPanel();
  expect(screen.getByText("No assumptions yet. Add what you know about the season, markdowns or promotions.")).toBeInTheDocument();
  expect(screen.getByText("Your assumption · not validated")).toBeInTheDocument();
});

it("shows the effect of a seasonal lift at once and remembers it", () => {
  const view = renderPanel();
  set("Seasonal lift (%)", "20");
  set("Seasonal lift to week", "2");
  expect(screen.getByText("With your assumptions: 440 units (+10.0% vs the base scenario)")).toBeInTheDocument();
  expect(screen.getByRole("table")).toHaveTextContent("120");
  view.unmount();
  renderPanel();
  expect(screen.getByText("With your assumptions: 440 units (+10.0% vs the base scenario)")).toBeInTheDocument();
});

it("explains the markdown rule and that revenue is not shown", () => {
  renderPanel();
  expect(screen.getByText(/each 1% off is assumed to sell 1.2% more units/i)).toBeInTheDocument();
  expect(screen.getByText("Markdowns lower the price per unit; revenue is not shown here.")).toBeInTheDocument();
});

it("resets everything", async () => {
  const user = userEvent.setup();
  renderPanel();
  set("Promotion lift (%)", "50");
  await user.click(screen.getByRole("button", { name: "Reset assumptions" }));
  expect(screen.getByText("No assumptions yet. Add what you know about the season, markdowns or promotions.")).toBeInTheDocument();
});
