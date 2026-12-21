import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyTheme, useTheme } from "./theme";

beforeEach(() => { localStorage.clear(); document.documentElement.classList.remove("dark"); useTheme.setState({ dark: false }); });
afterEach(() => vi.restoreAllMocks());

it("toggles the shared theme state", () => {
  useTheme.getState().toggle();
  expect(useTheme.getState().dark).toBe(true);
});

it("applies the theme to the page and remembers it", () => {
  applyTheme(true);
  expect(document.documentElement).toHaveClass("dark");
  expect(localStorage.getItem("sanket.theme")).toBe("dark");
});

it("still applies the theme when storage is blocked", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  expect(() => applyTheme(true)).not.toThrow();
  expect(document.documentElement).toHaveClass("dark");
});
