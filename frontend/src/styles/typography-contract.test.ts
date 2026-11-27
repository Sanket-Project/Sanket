import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const rootCss = readFileSync("src/styles/index.css", "utf8");
const landingCss = readFileSync("src/styles/landing.css", "utf8");
const liveConsoleCss = readFileSync("src/pages/landing/live-console.css", "utf8");
const html = readFileSync("index.html", "utf8");

function userFacingSources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return userFacingSources(path);
    if (!/\.(css|tsx)$/.test(name) || /\.test\./.test(name)) return [];
    return [readFileSync(path, "utf8")];
  });
}

describe("application typography contract", () => {
  it("gives workspace headings readable sans type, normal spacing and comfortable leading", () => {
    const workspace = rootCss.slice(rootCss.indexOf("/* Workspace heading readability */"));
    expect(workspace).toMatch(/#app-shell-root[\s\S]*font-family:\s*"DM Sans"/);
    expect(workspace).toContain("letter-spacing: normal");
    expect(workspace).toContain("line-height: 1.4");
  });
  it("loads the three approved families once from the document head", () => {
    const fontStylesheets = html.match(/href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+"/g) ?? [];

    expect(fontStylesheets).toHaveLength(1);
    expect(fontStylesheets[0]).toContain("family=DM+Mono");
    expect(fontStylesheets[0]).toContain("family=DM+Sans");
    expect(fontStylesheets[0]).toContain("family=DM+Serif+Display");
  });

  it("uses DM Sans for UI, DM Serif Display for headings, and DM Mono for data", () => {
    expect(rootCss).toMatch(/body,[\s\S]*font-family:\s*"DM Sans"/);
    expect(rootCss).toMatch(/\.font-heading, \.font-display[\s\S]*font-family:\s*"DM Serif Display"/);
    expect(rootCss).toMatch(/\.font-mono, \.tabular, \.metric[\s\S]*font-family:\s*"DM Mono"/);
    expect(liveConsoleCss).toContain('--lc-font-display: "DM Serif Display"');
    expect(liveConsoleCss).toContain('--lc-font-body: "DM Sans"');
    expect(liveConsoleCss).toContain('--lc-font-mono: "DM Mono"');
    expect(landingCss).toContain("font-family: 'DM Sans'");
  });

  it("contains no competing font families or component-level font overrides", () => {
    const source = [html, ...userFacingSources("src")].join("\n");

    expect(source).not.toMatch(
      /(?:Geist Sans|Space Grotesk|Space\+Grotesk|IBM Plex|IBM\+Plex|Instrument\+Serif|Instrument Serif|JetBrains\+Mono|JetBrains Mono|SF Pro Display)/,
    );
    expect(source).not.toMatch(/fontFamily\s*:/);
  });
});
