// Synthetic browser-review responses only. This entry is never imported by src/
// or shipped by the production Vite build. It cannot read or mutate a workspace.
import { AxiosError } from "axios";
import { apiClient } from "../src/api/client";

const codes = ["REVIEW-001", "REVIEW-002", "REVIEW-003", "REVIEW-004", "REVIEW-005"];
const statuses = ["critical", "low", "low", "healthy", "excess"];
const weekly = [1450, 1540, 1380, 1510, 1490, 1530, 1620, 1460, 1760, 1690, 1590, 1740];
const date = (week: number) => new Date(Date.UTC(2026, 7, 3 + week * 7)).toISOString().slice(0, 10);
const forecast = { run_id: "synthetic-review", completed_at: "2026-10-26T08:00:00Z", age_seconds: 7200, horizon_weeks: 12, total_skus: 5, offset: 0, limit: 6, has_more: false, omitted_count: 0, location_status: "ready", rows: Array.from({ length: 12 }, (_, i) => ({ sku_id: "portfolio", forecast_date: date(12 + i), p10: 850 + i * 35, p50: 1640 + i * 12 + (i % 3) * 55, p90: 2780 + i * 46 })) };

const now = "2026-10-26T08:00:00Z";
const products = [
  { id: "review-product-1", tenant_id: "review", industry: "fashion", external_id: "RV-P1", name: "Review linen shirt", brand: "Review brand", category: "Shirts", subcategory: "Linen", status: "active", attributes: { fabric: "Linen" }, created_at: now, updated_at: now },
  { id: "review-product-2", tenant_id: "review", industry: "fashion", external_id: "RV-P2", name: "Review cotton kurta", brand: null, category: "Kurtas", subcategory: null, status: "seasonal", attributes: {}, created_at: now, updated_at: now },
];
const skus = codes.map((code, i) => ({ id: code, tenant_id: "review", product_id: i < 3 ? "review-product-1" : "review-product-2", industry: "fashion", sku_code: code, external_id: null, gtin: null, description: `Review SKU ${i + 1}`, unit_cost: i === 4 ? null : 400 + i * 50, unit_price: i === 4 ? null : 900 + i * 100, currency: "INR", lead_time_days: [14, 30, 50, null, 21][i], moq: 10, safety_stock: [20, 15, null, 30, 10][i], reorder_point: [30, 30, null, 40, 25][i], attributes: {}, is_active: i !== 3, created_at: now, updated_at: now }));
const stores = ["Hyderabad", "Warangal"];
const coverage = { industry: "fashion", as_of: "2026-10-26", skus: codes.map((code, i) => ({ sku_id: code, sku_code: code, lead_time_days: 14, lead_time_assumed: i === 2, demand: { basis: "forecast", weekly_units: 50, run_id: "synthetic-review", reason: "Synthetic review fixture" }, sku_wide: { available_units: 20 + i * 50, inbound_units: 0, cover_days: [3, 8, 10, 30, 90][i], status: statuses[i], reason: "Synthetic review fixture" }, locations: stores.map((location, j) => ({ location, available_units: 10 + i * 25, on_hand_units: 10 + i * 25, inbound_units: j * 5, as_of: "2026-10-26", stock_stale: false, location_demand: { weekly_units: 25, weeks_observed: 12, basis: "location_sales" }, cover_days: i === 1 && j === 1 ? null : [3, 8, 10, 30, 90][i], status: i === 1 && j === 1 ? null : statuses[i], reason: "Synthetic review fixture", demand_basis: "forecast" })) })) };
const levels = codes.flatMap((code, i) => stores.map((location, j) => ({ sku_id: code, sku_code: code, location, on_hand_units: 10 + i * 25, inbound_units: j * 5, reserved_units: 0, available_units: 10 + i * 25, as_of: "2026-10-26", source: "csv" })));
const overview = { industry: "fashion", offset: 0, limit: 25, total_skus: 5, total_positions: 10, totals: { available_units: levels.reduce((s, l) => s + l.available_units, 0), inbound_units: levels.reduce((s, l) => s + l.inbound_units, 0) }, locations: stores, skus: codes.map((code, i) => ({ sku_id: code, sku_code: code, product_name: i < 3 ? "Review linen shirt" : "Review cotton kurta" })), levels, coverage, recommendations: [{ sku_id: "REVIEW-001", location: "Hyderabad", headline: "Review Hyderabad order" }] };
const decision = (i: number) => ({ id: `review-decision-${i}`, sku_id: codes[i], sku_code: codes[i], kind: "purchase_order", status: "open", urgency: i === 0 ? "critical" : "high", headline: `Raise a purchase order for ${60 + i * 20} units`, recommended_units: 60 + i * 20, baseline_units: 80 + i * 20, accepted_units: null, confidence: 72 - i * 20, confidence_band: i === 0 ? "moderate" : "low", currency: "INR", unit_cost: i === 0 ? 400 : null, unit_price: 900, reasons: [{ code: "cover", text: "Stock cover is shorter than the supplier lead time." }], economics: { currency: "INR", capital_committed: i === 0 ? 24000 : null, revenue_protected: 9000 }, inputs: { lead_time_days: 14, review_period_days: 28, protection_days: 42, service_level: 0.95, z: 1.64, demand_p50_over_window: 60, demand_p90_over_window: 72, sigma_over_window: 5, safety_stock_units: 9, order_up_to: 69, on_hand_units: 3, reserved_units: 0, inbound_units: 0, position_units: 3, days_of_cover: 3 + i, moq: 10, unit_cost: i === 0 ? 400 : null, unit_price: 900, lead_time_assumed: i === 1, forecast_horizon_weeks: 12, holding_cost_pct: 0.25 }, linked_alert_id: null, created_at: now, decided_at: null, expires_at: null });
const decisions = { industry: "fashion", status: "open", count: 2, decisions: [decision(0), decision(1)], totals: { purchase_orders: 2, units_to_order: 140, capital_committed: null, working_capital_released_vs_baseline: null, revenue_protected: 18000, money_complete: false, critical: 1, currency: "INR" } };
// The Dashboard reference composition is pinned to an empty queue (premium-minimal.spec); only the decision screens get rows.
const screen = new URLSearchParams(location.search).get("screen") ?? "";
const decisionScreens = new Set(["Decisions", "ShortageAlerts"]);
const emptyDecisions = { industry: "fashion", status: "open", count: 0, decisions: [], totals: { purchase_orders: 0, units_to_order: 0, revenue_protected: 0, money_complete: true, critical: 0, currency: "INR" } };
const money = (n: number) => ({ INR: { revenue_at_risk: n, excess_inventory_cost: n / 4, total_impact: n * 1.25, holding_cost_annual: n / 2, stockout_exposure_cost: n } });
const financialImpact = { industry: "fashion", horizon_weeks: 12, run_id: "synthetic-review", currency: "INR", total_revenue_at_risk: 18000, total_excess_cost: 4500, net_impact: 22500, totals_by_currency: money(18000), by_sku: codes.slice(0, 4).map((code, i) => ({ sku_id: code, sku_code: code, currency: "INR", unit_price: 900 + i * 100, unit_cost: 400 + i * 50, p50_demand: 60 + i * 10, p90_demand: 72 + i * 12, safety_stock: 20, revenue_at_risk: 4000 + i * 500, excess_inventory_cost: 1000, total_impact: 5000 + i * 500 })) };
const costAnalysis = { industry: "fashion", holding_cost_pct: 0.25, currency: "INR", totals: { annual_holding_cost: 9000, stockout_exposure_cost: 18000, total_impact: 27000 }, totals_by_currency: money(18000), skus: codes.slice(0, 4).map((code, i) => ({ sku_id: code, sku_code: code, currency: "INR", unit_cost: 400 + i * 50, unit_price: 900 + i * 100, on_hand_units: 20 + i * 50, on_hand_source: i === 3 ? "fallback" : "inventory", safety_stock: 20, reorder_point: 30, holding_cost_annual: 2000 + i * 250, excess_holding_cost: 500, stockout_exposure_cost: 4000 + i * 500, total_impact: 6500 + i * 750 })) };
const roiLine = (key: string, label: string, tier: string, value: number | null, extra: object = {}) => ({ key, label, tier, value, unit: "currency", currency: value == null ? null : "INR", values_by_currency: value == null ? {} : { INR: value }, additive: true, basis: "Synthetic review fixture", evidence_count: value == null ? 0 : 2, details: value == null ? [] : [{ sku_code: "REVIEW-001", units: 60, value }], ...extra });
const roiLines = [roiLine("revenue_at_risk_open", "Revenue at risk on open orders", "opportunity", 18000), roiLine("working_capital_vs_baseline", "Working capital below baseline", "estimated_at_approval", 8000), roiLine("carrying_cost_implied", "Carrying cost implied", "estimated_at_approval", 230, { additive: false }), roiLine("realized_savings", "Realised savings", "observed", null)];
const roi = { industry: "fashion", window_days: 90, currency: "INR", currencies: ["INR"], lines: roiLines, adoption: { recommendations_accepted: 1, recommendations_open: 2 }, caveat: "Synthetic review fixture. Estimates are not savings until receipts and sales confirm them.", tiers: { opportunity: { label: "Opportunity on open recommendations", status: "estimate", lines: [roiLines[0]] }, estimated_at_approval: { label: "Estimated when you approved — not observed savings", status: "estimate", lines: [roiLines[1], roiLines[2]] }, observed: { label: "Observed outcomes", status: "not_measurable", lines: [roiLines[3]] } } };
const trends = { catalogue: { product_count: 2, sku_count: 5 }, period: { days: 28, start: "2026-09-29", end: "2026-10-26", previous_start: "2026-09-01" }, sales: { status: "available", current_units: 6040, previous_units: 5980, change_pct: 1, observations: 28, as_of: "2026-10-26", series: weekly.slice(-4).map((units, i) => ({ date: date(8 + i), units })), leaders: codes.slice(0, 3).map((code, i) => ({ sku_id: code, sku_code: code, product_name: "Review linen shirt", current_units: 900 - i * 200, previous_units: 850 - i * 150, change_pct: i === 2 ? null : 5.9 - i * 3 })) }, external: { status: "no_matches", as_of: null, items: [] } };
const alerts = [{ id: "review-alert-1", tenant_id: "review", industry: "fashion", sku_id: "REVIEW-001", rule_id: "review-rule", severity: "critical", status: "open", risk_score: 0.82, coverage_days: 3, p10_demand: null, p50_demand: 50, p90_demand: null, trend_score: null, drivers: [], title: "REVIEW-001 runs out before the next delivery", message: "Synthetic review fixture: 3 days of cover against a 14-day lead time.", fired_at: now, acknowledged_by: null, acknowledged_at: null, resolved_at: null }];
const rules = [{ id: "review-rule", rule_name: "Default stock cover", warn_coverage_days: 21, critical_coverage_days: 7, inventory_weight: 0.5, p90_weight: 0.3, trend_weight: 0.2, cooldown_minutes: 360 }];

export function installPlanningFixture() {
  apiClient.defaults.adapter = async config => {
    const url = config.url ?? "";
    let data: unknown;
    if (/\/skus\/[^/]+$/.test(url)) data = skus.find((s) => url.endsWith(`/${s.id}`)) ?? skus[0];
    else if (/\/products\/[^/]+$/.test(url)) data = products.find((p) => url.endsWith(`/${p.id}`)) ?? products[0];
    else if (url.includes("/skus")) data = skus;
    else if (url.includes("/products")) data = products;
    else if (url.includes("/inventory/overview")) data = overview;
    else if (url.includes("/inventory/cost-analysis")) data = costAnalysis;
    else if (url.includes("/financial/impact")) data = financialImpact;
    else if (url.includes("/roi/summary")) data = roi;
    else if (url.includes("/trends/company/catalogue")) data = { items: [], total: 0, limit: 30, offset: 0 };
    else if (url.includes("/trends/company")) data = trends;
    else if (url.includes("/forecasts/generate")) data = { rows: forecast.rows.map((r) => ({ ...r, sku_id: "REVIEW-001", p10: Math.round(r.p10 / 10), p50: Math.round(r.p50 / 10), p90: Math.round(r.p90 / 10) })) };
    else if (url.includes("/alerts/rules")) data = rules;
    else if (url.includes("/decisions")) data = decisionScreens.has(screen) ? decisions : emptyDecisions;
    else if (url.includes("/forecasts/latest")) data = { forecast, refresh: null, stale: false };
    else if (url.includes("/forecasts/confidence")) data = { run_id: "synthetic-review", portfolio_confidence: 35, scored: 5, skus: codes.map((code, i) => ({ sku_id: code, sku_code: code, confidence: [28, 42, 38, 71, 63][i], band: i < 3 ? "low" : "moderate", actionable: false, reasons: ["Synthetic review fixture"], deductions: [] })) };
    else if (url.includes("/analytics/sales/timeseries")) data = { granularity: "week", current_bucket: "2026-10-26", series: weekly.map((units, i) => ({ bucket: date(i), units_sold: units })) };
    else if (url.includes("/inventory/coverage")) data = coverage;
    else if (url.includes("/data-quality/report")) data = { critical: 0, warnings: 3, issues_found: 3, health_score: 85, grade: "B", checks_run: 8, findings: [], fixable_automatically: [] };
    else if (url.includes("/integrations/catalog")) data = { connected: 2, total: 2, live: 2, groups: [] };
    else if (url.includes("/notifications/whatsapp")) data = { config: { enabled: false, recipients: [], send_hour: 8, timezone: "Asia/Kolkata" }, delivery: { state: "disabled" } };
    else if (url.includes("/industry/context")) data = { code: "fashion", display_name: "Fashion & Apparel", is_gxp: false };
    else if (url.includes("/billing/subscription")) data = { status: "active" };
    else if (url.includes("/billing/config")) data = { plans: [] };
    else if (url.includes("/alerts")) data = alerts;
    else throw new AxiosError("Synthetic review: this source is unavailable", "ERR_BAD_RESPONSE", config, undefined, { config, status: 503, statusText: "Unavailable", headers: {}, data: { detail: "Synthetic review source unavailable" } });
    return { config, status: 200, statusText: "OK", headers: {}, data };
  };
}
