import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HIDDEN_ROUTES, NAV_GROUPS, allDestinations, breadcrumbsFor, leafActive, navForIndustry } from "./navigation";

const app = readFileSync("src/App.tsx", "utf8");
const workspace = app.slice(app.indexOf('path="/workspace"'), app.indexOf('path="*"'));
const childPaths = [...workspace.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);

describe("navigation config", () => {
  it("gives every workspace route a breadcrumb trail", () => {
    expect(childPaths.length).toBeGreaterThan(20);
    for (const path of childPaths) {
      const url = `/workspace/${path.replace(":id", "example-id")}`;
      expect(breadcrumbsFor(url).at(-1)?.label, url).not.toBe("Dashboard");
    }
  });

  it("names the dashboard under Forecasting", () => {
    expect(breadcrumbsFor("/workspace")).toEqual([{ label: "Forecasting" }, { label: "Dashboard" }]);
  });

  it("shows the folded parent, tab or detail in a trail", () => {
    expect(breadcrumbsFor("/workspace/alerts")).toEqual([{ label: "Stock" }, { label: "Inventory", href: "/workspace/inventory" }, { label: "Shortage alerts" }]);
    expect(breadcrumbsFor("/workspace/forecasts/hybrid")).toEqual([{ label: "Forecasting" }, { label: "Forecasts", href: "/workspace/forecasts" }, { label: "Hybrid" }]);
    expect(breadcrumbsFor("/workspace/skus/abc")).toEqual([{ label: "Stock" }, { label: "Catalog", href: "/workspace/products" }, { label: "SKUs", href: "/workspace/skus" }, { label: "Detail" }]);
    expect(breadcrumbsFor("/workspace/integrations")).toEqual([{ label: "Data & connections", href: "/workspace/data-quality" }, { label: "Integrations" }]);
    expect(breadcrumbsFor("/workspace/billing")).toEqual([{ label: "Account" }, { label: "Billing" }]);
  });

  it("uses unique ids", () => {
    const ids = [
      ...NAV_GROUPS.flatMap((g) => g.entries.flatMap((e) => [e.id, ...(e.children ?? []).map((c) => c.id), ...(e.tabs ?? []).map((t) => t.id)])),
      ...HIDDEN_ROUTES.map((r) => r.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("folds the sidebar into eight entries plus Settings, forecasting first", () => {
    expect(navForIndustry("fashion").flatMap((g) => g.entries).map((e) => e.label)).toEqual([
      "Dashboard", "Forecasts", "Buying sheet", "Decisions", "Catalog", "Inventory", "Analytics", "Data & connections", "Settings",
    ]);
    expect(navForIndustry("fashion").map((g) => g.label)).toEqual(["Forecasting", "Stock", "Insights", null]);
  });

  it("shows GxP batches only to pharma", () => {
    expect(navForIndustry("fashion").some((g) => g.label === "Compliance")).toBe(false);
    expect(navForIndustry("pharma").find((g) => g.label === "Compliance")?.entries.map((e) => e.label)).toEqual(["GxP batches"]);
  });

  it("treats Forecasts as active on its Hybrid tab, and Dashboard only on its own page", () => {
    const forecasts = NAV_GROUPS[0].entries[1];
    expect(leafActive(forecasts, "/workspace/forecasts/hybrid")).toBe(true);
    expect(leafActive(NAV_GROUPS[0].entries[0], "/workspace/forecasts")).toBe(false);
  });

  it("offers every page and tab as a quick-actions destination", () => {
    const labels = allDestinations("fashion").map((d) => d.label);
    for (const label of ["Dashboard", "Hybrid forecast", "Products", "Shortage alerts", "Market trends", "Webhooks", "Billing"]) expect(labels).toContain(label);
    expect(labels).not.toContain("GxP batches");
    expect(allDestinations("pharma").map((d) => d.label)).toContain("GxP batches");
  });

  it("lists Release admin in navigation and search only for workspace owners and admins", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(navForIndustry("fashion", role).flatMap((g) => g.entries).map((e) => e.to)).toContain("/workspace/admin");
      expect(allDestinations("fashion", role).map((e) => e.to)).toContain("/workspace/admin");
    }
    for (const role of ["analyst", "viewer", "api_service", null] as const) {
      expect(navForIndustry("fashion", role).flatMap((g) => g.entries).map((e) => e.to)).not.toContain("/workspace/admin");
      expect(allDestinations("fashion", role).map((e) => e.to)).not.toContain("/workspace/admin");
    }
    expect(breadcrumbsFor("/workspace/admin")).toEqual([{ label: "Release admin" }]);
  });
});
