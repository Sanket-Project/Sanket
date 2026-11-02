import { apiClient } from "@/api/client";

/**
 * Revenue is in the currency of the SKUs that sold. When a bucket mixes
 * currencies the API does not add them up: gross/net are null and the
 * per-currency figures are in revenue_by_currency.
 */
export interface SalesBucket {
  units_sold: number;
  gross_revenue: number | null;
  net_revenue: number | null;
  currency: string | null;
  revenue_by_currency: Record<string, number>;
  returns: number;
  transactions: number;
  period_start: string;
  revenue_delta: number | null;
  units_delta: number | null;
}

export interface SalesSummaryResponse {
  industry: string;
  as_of: string;
  today: SalesBucket;
  week: SalesBucket;
  month: SalesBucket;
  year: SalesBucket;
  /** The single currency of all revenue shown, or null when there are several. */
  currency: string | null;
  currencies: string[];
}

export interface SalesTimeseriesPoint {
  bucket: string;
  /** null before the tenant's first recorded sale (no records); 0 is an observed zero. */
  units_sold: number | null;
  /** Sales records (orders), not items. null before the first sale; absent from older responses. */
  transactions?: number | null;
  gross_revenue: number | null;
  net_revenue: number | null;
  revenue_by_currency?: Record<string, number>;
}

/**
 * Totals for the window of equal length just before the requested range. The API
 * withholds the whole block (null) when recorded history does not reach back to its
 * start, and withholds gross_revenue when its currency is not the range's.
 */
export interface SalesPreviousPeriod {
  period_start: string;
  period_end: string;
  units_sold: number;
  transactions: number;
  gross_revenue: number | null;
  currency: string | null;
  revenue_by_currency: Record<string, number>;
}

export interface SalesTimeseriesResponse {
  industry: string;
  granularity: "day" | "week" | "month";
  lookback_days: number;
  currency: string | null;
  currencies: string[];
  /** Earliest recorded sale for the tenant + industry, if any. */
  first_sale_at?: string | null;
  /** The bucket containing "now" — still filling up, so incomplete. */
  current_bucket?: string;
  /** Units are gross; returns are not netted. */
  units_basis?: string;
  previous_period?: SalesPreviousPeriod | null;
  series: SalesTimeseriesPoint[];
}

export interface TopProductRow {
  sku_id: string;
  sku_code: string;
  product_name: string;
  units_sold: number;
  gross_revenue: number;
  currency: string | null;
  returns: number;
}

export interface TopProductsResponse {
  industry: string;
  period: string;
  products: TopProductRow[];
}

export type TopProductPeriod = "today" | "week" | "month" | "year" | "all";

export type LocationNoun = "warehouse" | "store" | "location";

export interface BranchRow {
  code: string;
  name: string;
  units_sold: number;
  gross_revenue: number | null;
  currency: string | null;
  revenue_by_currency: Record<string, number>;
  /** Share of items sold across named warehouses. */
  share: number | null;
  /** Items sold against the earlier window. Null unless history reaches back to it. */
  change_pct: number | null;
}

export interface BranchSalesResponse {
  industry: string;
  period_start: string;
  as_of: string;
  unassigned_records: number;
  noun: LocationNoun;
  branches: BranchRow[];
}

export interface BranchSkuRow {
  sku_id: string;
  sku_code: string;
  product_name: string;
  variant: string | null;
  units_sold: number;
  /** Null when any record lacks an amount: unavailable, not zero. */
  gross_revenue: number | null;
  currency: string | null;
  returns: number;
  group: "good" | "mid" | "low" | "new" | null;
}

export interface BranchSkusResponse { location: string; total: number; offset: number; limit: number; skus: BranchSkuRow[] }

export const salesAnalyticsApi = {
  deleteAll: (): Promise<{ deleted: number; industry: string }> =>
    apiClient.delete("/analytics/sales/all").then(r => r.data),
  branches: (lookbackDays = 365, granularity: "day" | "week" | "month" = "month"): Promise<BranchSalesResponse> =>
    apiClient.get("/analytics/sales/branches", { params: { lookback_days: lookbackDays, granularity } }).then(r => r.data),
  branchSkus: (location: string, lookbackDays: number, offset: number, limit: number): Promise<BranchSkusResponse> =>
    apiClient.get("/analytics/sales/branch-skus", { params: { location, lookback_days: lookbackDays, offset, limit } }).then(r => r.data),
  summary: (location?: string): Promise<SalesSummaryResponse> =>
    apiClient.get("/analytics/sales/summary", { params: location ? { location } : {} }).then((r) => r.data),

  timeseries: (
    granularity: "day" | "week" | "month" = "day",
    lookbackDays = 30,
    location?: string,
  ): Promise<SalesTimeseriesResponse> =>
    apiClient
      .get("/analytics/sales/timeseries", {
        params: { granularity, lookback_days: lookbackDays, ...(location ? { location } : {}) },
      })
      .then((r) => r.data),

  topProducts: (period: TopProductPeriod = "month", limit = 10, location?: string): Promise<TopProductsResponse> =>
    apiClient
      .get("/analytics/sales/top-products", { params: { period, limit, ...(location ? { location } : {}) } })
      .then((r) => r.data),
};
