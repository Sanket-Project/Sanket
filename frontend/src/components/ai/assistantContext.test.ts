import { describe, expect, it } from "vitest";
import { ASSISTANT_PAGES, assistantContextFor } from "./assistantContext";

describe("assistant page context", () => {
  it.each([
    ["/workspace", "dashboard", "Dashboard"],
    ["/workspace/forecasts/hybrid", "forecasts", "Forecasts"],
    ["/workspace/buying-sheet", "buying_sheet", "Buying sheet"],
    ["/workspace/products", "products", "Products"],
    ["/workspace/skus/3f0c1d7e-0000-4000-8000-000000000000", "skus", "SKUs"],
    ["/workspace/inventory", "inventory", "Stock levels"],
    ["/workspace/alerts", "alerts", "Shortage alerts"],
    ["/workspace/sales-analytics", "sales", "Sales"],
    ["/workspace/trends", "trends", "Market trends"],
    ["/workspace/integrations", "data", "Data & connections"],
    ["/workspace/settings", "other", "Your workspace"],
  ])("knows %s is the %s screen", (path, page, label) => {
    expect(assistantContextFor(path)).toMatchObject({ page, label });
  });

  it("suggests three questions for every screen, phrased the way the planner accepts", () => {
    for (const page of ASSISTANT_PAGES) {
      const { suggestions } = assistantContextFor(page.path);
      expect(suggestions).toHaveLength(3);
      for (const question of suggestions) {
        expect(question.length).toBeGreaterThanOrEqual(3);
        // The data-QA planner refuses relative past periods and years for sales totals.
        expect(question).not.toMatch(/\b(last|previous|prior|yesterday)\b|\b20\d{2}\b/i);
      }
    }
  });
});
