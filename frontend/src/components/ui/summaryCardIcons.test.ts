import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";

// The import dialog's three counters are status read-outs, not page summaries.
const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((file) => file.replace(/\\/g, "/"))
  .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx") && !file.endsWith("ImportModal.tsx"));

it("gives every summary card an icon", () => {
  const bare: string[] = [];
  for (const file of sources) {
    const source = ts.createSourceFile(file, readFileSync(`src/${file}`, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
        && ["MetricTile", "KpiTrendCard"].includes(node.tagName.getText(source))
        && !node.attributes.properties.some((prop) => prop.name?.getText(source) === "icon")) {
        bare.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(bare).toEqual([]);
});

it("gives every dashboard card an icon in its own colour", () => {
  const cards = ["BuyPlanBrief", "TopDecision", "StockAtRisk", "InventorySnapshot", "BestSellers", "DataHealth"];
  const plain = cards.filter((name) => !/<Card\b[^\n]*\bicon=\{[^\n]*\bhue="/.test(readFileSync(`src/components/dashboard/${name}.tsx`, "utf8")));
  expect(plain).toEqual([]);
});
