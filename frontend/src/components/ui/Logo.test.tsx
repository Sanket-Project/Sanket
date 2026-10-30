import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import BrandLogo from "./Logo";

describe("BrandLogo", () => {
  it("uses the supplied wordmark asset with an accessible label", () => {
    render(<BrandLogo />);

    const logo = screen.getByRole("img", {
      name: "Sanket — Supply Chain & Forecasting",
    });

    expect(logo).toHaveAttribute("src", "/sanket-wordmark.png");
  });

  it("gives the dark wordmark a light surface in dark mode", () => {
    render(<BrandLogo />);

    expect(screen.getByRole("img").className).toContain("dark:bg-white");
  });
});
