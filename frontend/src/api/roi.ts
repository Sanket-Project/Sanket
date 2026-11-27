import { apiClient } from "@/api/client";

const AUDIT_TIMEOUT_MS = 130_000;

export type RoiTier = "opportunity" | "estimated_at_approval" | "observed";

/**
 * One figure on the ROI dashboard.
 *
 * `value` is nullable: a metric with no evidence yet reports `null` plus a
 * `basis` saying what it is waiting for, and a money figure spanning several
 * currencies has no single value — read `values_by_currency` instead.
 */
export interface RoiLine {
  key: string;
  label: string;
  tier: RoiTier;
  value: number | null;
  unit: "currency" | "count" | "percent" | "units";
  currency: string | null;
  values_by_currency: Record<string, number>;
  /** False for figures derived from another line; adding them double-counts. */
  additive: boolean;
  basis: string;
  evidence_count: number;
  details: Array<Record<string, unknown>>;
}

export interface RoiTierBlock {
  label: string;
  /** "estimate" | "measured" | "not_measurable" */
  status: string;
  lines: RoiLine[];
}

export interface RoiSummary {
  industry: string;
  window_days: number;
  currency: string | null;
  currencies: string[];
  tiers: Record<RoiTier, RoiTierBlock>;
  lines: RoiLine[];
  adoption: {
    recommendations_accepted: number;
    recommendations_open: number;
  };
  caveat: string;
}

interface AuditServiceResult {
  unmet_units: number;
  stockout_weeks: number;
  fill_rate_pct: number | null;
}

interface AuditInventoryValue {
  average_inventory_value: number | null;
  holding_cost: number | null;
  stockout_cost: number | null;
}

export interface WorkingCapitalAuditResult {
  provenance: "simulated";
  forecast_model: string;
  first_week: string;
  last_week: string;
  sku_count: number;
  weeks: number;
  assumptions: {
    demand_source: "recorded_sales";
    baseline_source: "uploaded_orders";
    opening_pipeline: "empty_for_both";
    holding_cost_rate: number;
    lead_time_rounding: "ceil_days_to_weeks";
    review_period_days: number;
  };
  baseline: AuditServiceResult;
  sanket: AuditServiceResult;
  savings: {
    unmet_units_avoided: number;
    stockout_weeks_avoided: number;
    fill_rate_delta_pct: number | null;
  };
  currencies: Array<{
    currency: string;
    sku_count: number;
    missing_unit_cost_skus: number;
    missing_stockout_cost_skus: number;
    baseline: AuditInventoryValue;
    sanket: AuditInventoryValue;
    savings: {
      working_capital_released: number | null;
      holding_cost_saved: number | null;
      stockout_cost_saved: number | null;
    };
  }>;
  warnings: Array<{ code: string; message: string }>;
}

export const roiApi = {
  summary: (windowDays = 90): Promise<RoiSummary> =>
    apiClient.get("/roi/summary", { params: { window_days: windowDays } }).then((r) => r.data),
  workingCapitalAudit: (file: File): Promise<WorkingCapitalAuditResult> => {
    const data = new FormData();
    data.append("file", file);
    return apiClient.post<WorkingCapitalAuditResult>("/roi/working-capital-audit", data, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: AUDIT_TIMEOUT_MS,
    }).then((r) => r.data);
  },
};
