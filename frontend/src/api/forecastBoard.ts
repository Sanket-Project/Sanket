import { apiClient } from "@/api/client";

export type BoardGroup = "good" | "mid" | "low" | "new" | "all";
export type BoardFilter = "order" | "move" | "excess" | "needs_check";
export type AdviceState = "act" | "check" | "blocked" | "decided" | "none";

export interface BoardCard {
  sku_id: string;
  sku_code: string;
  product_name: string;
  variant: string | null;
  group: BoardGroup;
  speed: { units_per_week: number; units_90: number; faster_than_pct: number | null };
  /** Last 4 complete weeks against the 4 before. null when there is nothing to compare. */
  trend_pct: number | null;
  /** Zero is an observed zero. Weeks before the first sale are left out. */
  history: { week: string; units: number }[];
  forecast: { week: string; p10: number; p50: number; p90: number }[];
  cover_days: number | null;
  advice: { state: AdviceState; kind: string | null; text: string; note: string; urgency: string | null;
    more_actions: number; decision_id: string | null };
}

export interface BoardResponse {
  state: "ready" | "no_forecast" | "no_sales" | "few_skus";
  reason: string | null;
  run: { id: string; completed_at: string | null; horizon_weeks: number; source: string | null } | null;
  advice: { updated_at: string | null; current: boolean; blocked_reason: string | null; forecast_too_old?: boolean };
  summary: Record<BoardFilter, number>;
  groups: Partial<Record<BoardGroup, { count: number; cards: BoardCard[] }>>;
  hidden_no_stock_no_sales: number;
}

export interface BoardCardsResponse { group: BoardGroup; total: number; offset: number; limit: number; cards: BoardCard[] }

export interface WhyResponse {
  title: string;
  sku_code: string;
  product_name: string;
  variant: string | null;
  group: BoardGroup;
  lead: string;
  speed: string;
  /** Rows that add up to the last row, which has total: true. */
  working: { label: string; units: number; total?: boolean }[];
  facts: string[];
  readiness_reasons: string[];
  warehouses: { name: string; available_units: number; weekly_units: number | null; cover_days: number | null; status: string | null }[];
  other_actions: string[];
  flags: string[];
  decision_id: string | null;
  run_id: string;
}

export interface BoardParams { search?: string; needsAction?: boolean; filter?: BoardFilter | null }

const query = ({ search, needsAction, filter }: BoardParams) => ({
  ...(search ? { search } : {}), ...(needsAction ? { needs_action: true } : {}), ...(filter ? { filter } : {}),
});

export const forecastBoardApi = {
  get: (params: BoardParams = {}) =>
    apiClient.get<BoardResponse>("/forecasts/board", { params: query(params) }).then((r) => r.data),
  cards: (group: BoardGroup, offset: number, limit: number, params: BoardParams = {}) =>
    apiClient.get<BoardCardsResponse>("/forecasts/board/cards", { params: { group, offset, limit, ...query(params) } }).then((r) => r.data),
  why: (skuId: string) =>
    apiClient.get<WhyResponse>(`/forecasts/board/skus/${skuId}/why`).then((r) => r.data),
};
