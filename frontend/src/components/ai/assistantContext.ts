import { leafActive } from "@/config/navigation";

/** Mirrors the backend's closed list (app/services/llm/interactive.py AssistantPage). */
export type AssistantPage =
  | "dashboard" | "forecasts" | "buying_sheet" | "decisions" | "products" | "skus" | "inventory"
  | "alerts" | "sales" | "trends" | "roi" | "data" | "other";

export interface AssistantContext { page: AssistantPage; label: string; suggestions: string[] }

/*
 * Suggestions are written to what /ai/data-qa can answer from aggregates today: sales totals for
 * today, this week, this month or this year; stock and inbound totals; the change in units sold
 * over a recent window; and the saved forecast. The planner refuses "last", "previous" and
 * explicit years for sales totals, and product names never leave the server, so no suggestion
 * asks for either.
 */
const STOCK_NOW = "How many units are available in stock right now?";
const INBOUND = "How many units are inbound?";
const STOCKED_SKUS = "How many SKUs have recorded stock?";
const SALES_TREND = "How have units sold changed over the past 30 days?";
const UNITS_MONTH = "How many units have we sold this month?";
const REVENUE_MONTH = "What is net revenue this month?";
const FORECAST_AHEAD = "What does the saved forecast expect over the next four weeks?";

interface PageEntry extends AssistantContext { path: string; also?: string[]; exact?: boolean }

export const ASSISTANT_PAGES: PageEntry[] = [
  { page: "dashboard", label: "Dashboard", path: "/workspace", exact: true, suggestions: [SALES_TREND, STOCK_NOW, FORECAST_AHEAD] },
  { page: "forecasts", label: "Forecasts", path: "/workspace/forecasts",
    suggestions: [FORECAST_AHEAD, "How many SKUs does the saved forecast cover?", SALES_TREND] },
  { page: "buying_sheet", label: "Buying sheet", path: "/workspace/buying-sheet", suggestions: [STOCK_NOW, INBOUND, FORECAST_AHEAD] },
  { page: "decisions", label: "Decisions", path: "/workspace/decisions", suggestions: [STOCK_NOW, FORECAST_AHEAD, SALES_TREND] },
  { page: "products", label: "Products", path: "/workspace/products", suggestions: [STOCKED_SKUS, UNITS_MONTH, SALES_TREND] },
  { page: "skus", label: "SKUs", path: "/workspace/skus", suggestions: [STOCKED_SKUS, INBOUND, REVENUE_MONTH] },
  { page: "inventory", label: "Stock levels", path: "/workspace/inventory", suggestions: [STOCK_NOW, INBOUND, STOCKED_SKUS] },
  { page: "alerts", label: "Shortage alerts", path: "/workspace/alerts", suggestions: [STOCK_NOW, FORECAST_AHEAD, INBOUND] },
  { page: "sales", label: "Sales", path: "/workspace/sales-analytics", also: ["/workspace/live-sales"],
    suggestions: [REVENUE_MONTH, "How many units have we sold this week?", SALES_TREND] },
  { page: "trends", label: "Market trends", path: "/workspace/trends", suggestions: [SALES_TREND, UNITS_MONTH, FORECAST_AHEAD] },
  { page: "roi", label: "ROI", path: "/workspace/roi", also: ["/workspace/financial"],
    suggestions: ["What is gross revenue this month?", "How many units were returned this month?", STOCK_NOW] },
  { page: "data", label: "Data & connections", path: "/workspace/data-quality",
    also: ["/workspace/integrations", "/workspace/notifications", "/workspace/webhooks"],
    suggestions: [STOCKED_SKUS, "How many sales transactions were recorded this month?", "How many SKUs does the saved forecast cover?"] },
  { page: "other", label: "Your workspace", path: "/workspace/settings", suggestions: [SALES_TREND, STOCK_NOW, FORECAST_AHEAD] },
];

const OTHER = ASSISTANT_PAGES[ASSISTANT_PAGES.length - 1];

export function assistantContextFor(pathname: string): AssistantContext {
  const entry = ASSISTANT_PAGES.find((candidate) => candidate.page !== "other" && [candidate.path, ...(candidate.also ?? [])]
    .some((to) => leafActive({ to, exact: candidate.exact }, pathname))) ?? OTHER;
  return { page: entry.page, label: entry.label, suggestions: entry.suggestions };
}
