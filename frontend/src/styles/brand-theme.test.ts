import { readFileSync } from "node:fs";
import postcss from "postcss";
import { expect, it } from "vitest";

const css = readFileSync("src/styles/index.css", "utf8");
const sheet = postcss.parse(css);
const tokens = (dark: boolean) => {
  const vars: Record<string, string> = {};
  sheet.walkRules((rule) => {
    if (rule.selector === (dark ? ".dark" : ":root")) rule.walkDecls((decl) => { vars[decl.prop] = decl.value; });
  });
  const resolve = (value: string): string => value.includes("var(") ? resolve(value.replace(/var\((--[\w-]+)\)/g, (_, key: string) => vars[key] ?? "")) : value;
  return (name: string) => resolve(vars[name]);
};

it("matches the logo: ink actions on a cream page", () => {
  const light = tokens(false);
  expect(light("--canvas-rgb")).toBe("251 247 242");
  expect(light("--accent-rgb")).toBe("26 23 20");
  expect(light("--accent-fg-rgb")).toBe("251 247 242");
});

it("inverts to cream actions on ink in the dark theme", () => {
  const dark = tokens(true);
  expect(dark("--canvas-rgb")).toBe("17 16 14");
  expect(dark("--accent-rgb")).toBe("246 237 224");
});

it("draws past sales in teal and the forecast in bronze, in both themes", () => {
  expect([tokens(false)("--chart-actual"), tokens(false)("--chart-forecast")]).toEqual(["#147D86", "#9A6324"]);
  expect([tokens(true)("--chart-actual"), tokens(true)("--chart-forecast")]).toEqual(["#71C9C8", "#D9A35F"]);
  // The sales trend is past sales too, so it must not fall back to the black accent.
  expect(readFileSync("src/components/sales/SalesTrendPlot.tsx", "utf8")).not.toContain("var(--accent)");
});

it("leaves no blue from the old palette in the stylesheet or the browser chrome", () => {
  expect(css).not.toMatch(/cobalt|#2F54EB|#8FA5F5|47 84 235|143 165 245/i);
  expect(readFileSync("index.html", "utf8")).toContain('name="theme-color" content="#FBF7F2"');
});

it("gives neighbouring summary cards different colours", () => {
  const turns: string[] = [];
  sheet.walkRules(/^\.metric-card/, (rule) => { rule.walkDecls("--tone", (decl) => { turns.push(decl.value); }); });
  expect(new Set(turns).size).toBe(5);
});
