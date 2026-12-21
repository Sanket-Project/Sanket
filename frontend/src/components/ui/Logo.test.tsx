import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BrandLogo, LogoMark } from "./Logo";

const NAME = "Sanket — Supply Chain & Forecasting";

describe("BrandLogo", () => {
  it("draws the wordmark inline in the text colour, with no box behind it", () => {
    render(<BrandLogo />);

    const logo = screen.getByRole("img", { name: NAME });

    expect(logo.tagName.toLowerCase()).toBe("svg");
    expect(logo).toHaveAttribute("fill", "currentColor");
    expect(logo.getAttribute("class")).toContain("text-content");
    expect(logo.getAttribute("class")).not.toMatch(/bg-/);
  });

  it("turns cream on layouts that stay dark in both themes", () => {
    render(<BrandLogo onDark />);

    expect(screen.getByRole("img", { name: NAME }).getAttribute("class")).toContain("--cream");
  });

  it("adds the tagline only where asked", () => {
    const { rerender } = render(<BrandLogo />);
    expect(screen.queryByText("PREDICT")).not.toBeInTheDocument();

    rerender(<BrandLogo tagline />);
    for (const word of ["PREDICT", "OPTIMIZE", "SUPPLY"]) expect(screen.getByText(word)).toBeInTheDocument();
  });

  it("offers the A and triangle as the compact mark, coloured by the theme", () => {
    render(<LogoMark />);

    const mark = screen.getByRole("img", { name: "SANKET" });

    expect(mark.querySelectorAll("path")).toHaveLength(2);
    expect(mark.innerHTML).toContain("var(--accent)");
    expect(mark.innerHTML).toContain("var(--accent-fg)");
  });
});
