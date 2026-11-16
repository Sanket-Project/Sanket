import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type RGB = [number, number, number];
const css = readFileSync("src/styles/index.css", "utf8");

function block(marker: string): string {
  const start = css.indexOf(marker);
  if (start < 0) throw new Error(`missing "${marker}" in index.css`);
  return css.slice(start, css.indexOf("}", start));
}
function rgbVar(source: string, name: string): RGB {
  const m = source.match(new RegExp(`--${name}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+);`));
  if (!m) throw new Error(`--${name} is not a plain "r g b" triple`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function numVar(source: string, name: string): number {
  const m = source.match(new RegExp(`--${name}:\\s*([\\d.]+);`));
  if (!m) throw new Error(`--${name} is not a number`);
  return Number(m[1]);
}
const channel = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]: RGB) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: RGB, b: RGB) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const over = (top: RGB, alpha: number, bottom: RGB): RGB => top.map((v, i) => v * alpha + bottom[i] * (1 - alpha)) as RGB;

const light = block("/* Glass tokens: light */");
const dark = block("/* Glass tokens: dark */");
const washes = ["wash-1-rgb", "wash-2-rgb", "wash-3-rgb", "wash-4-rgb"].map((name) => rgbVar(light, name));

// DESIGN.md token table: primary, body/label and supporting text.
const TEXT: Record<"light" | "dark", Record<string, RGB>> = {
  light: { primary: [21, 23, 28], muted: [84, 90, 104], subtle: [98, 104, 118] },
  dark: { primary: [237, 239, 243], muted: [176, 183, 196], subtle: [140, 148, 163] },
};

function worstCase(theme: "light" | "dark") {
  const source = theme === "light" ? light : dark;
  const canvas = rgbVar(source, "wash-canvas-rgb");
  const opacity = numVar(source, "wash-opacity");
  const glass = rgbVar(source, "glass-rgb");
  const alpha = numVar(source, "glass-alpha");
  // Each light field is strongest at its centre: the field colour at the wash opacity over the canvas.
  const under = [canvas, ...washes.map((wash) => over(wash, opacity, canvas))];
  const backgrounds = under.map((colour) => over(glass, alpha, colour));
  return Object.entries(TEXT[theme]).map(([role, text]) => ({ role, ratio: Math.min(...backgrounds.map((bg) => contrast(text, bg))) }));
}

describe("frosted glass keeps text readable", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`keeps every text token at 4.5:1 or better on ${theme} glass`, () => {
      for (const { role, ratio } of worstCase(theme)) expect(ratio, `${theme} ${role}`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("falls back to an opaque surface where blur is unsupported or transparency is reduced", () => {
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
  });

  it("keeps the wash static", () => {
    const wash = css.slice(css.indexOf(".app-wash {"), css.indexOf("}", css.indexOf(".app-wash {")));
    expect(wash).not.toMatch(/animation|transition/);
  });
});

it("documents the glass system and the forecast-first composition in DESIGN.md", () => {
  const doc = readFileSync("DESIGN.md", "utf8");
  for (const phrase of ["Subtle frost", "surface-glass", "Quick actions", "What we predict", "Standard forecast", "WinButton", "Disclosure"]) {
    expect(doc, phrase).toContain(phrase);
  }
  expect(doc).not.toContain("8/4 split");
});
