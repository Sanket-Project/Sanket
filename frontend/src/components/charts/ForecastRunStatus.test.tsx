import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ForecastRunStatus } from "./ForecastRunStatus";

it("marks a refused forecast run as the forecast error", () => {
  render(<ForecastRunStatus forecast={null} refreshing={false} generating={false} error="no SKU has the 8 weekly observations" />);
  const alert = screen.getByTestId("forecast-error");
  expect(alert).toHaveAttribute("role", "alert");
  expect(alert).toHaveTextContent("Forecast could not be generated. no SKU has the 8 weekly observations");
});
