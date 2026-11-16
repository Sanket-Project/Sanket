import { afterEach, expect, it, vi } from "vitest";
import { shortcutLabel } from "./platform";

afterEach(() => vi.restoreAllMocks());

it("labels the shortcut ⌘K on Apple devices", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  expect(shortcutLabel("K")).toBe("⌘K");
});

it("labels the shortcut Ctrl K elsewhere", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  expect(shortcutLabel("K")).toBe("Ctrl K");
});
