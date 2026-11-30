// Synthetic browser-review responses only. This entry is never imported by src/
// or shipped by the production Vite build. It cannot read or mutate a workspace.
import { AxiosError } from "axios";
import { apiClient } from "../src/api/client";

const codes = ["REVIEW-001", "REVIEW-002", "REVIEW-003", "REVIEW-004", "REVIEW-005"];
const statuses = ["critical", "low", "low", "healthy", "excess"];
const weekly = [1450, 1540, 1380, 1510, 1490, 1530, 1620, 1460, 1760, 1690, 1590, 1740];
const date = (week: number) => new Date(Date.UTC(2026, 7, 3 + week * 7)).toISOString().slice(0, 10);
const forecast = { run_id: "synthetic-review", completed_at: "2026-10-26T08:00:00Z", age_seconds: 7200, horizon_weeks: 12, total_skus: 5, offset: 0, limit: 6, has_more: false, omitted_count: 0, location_status: "ready", rows: Array.from({ length: 12 }, (_, i) => ({ sku_id: "portfolio", forecast_date: date(12 + i), p10: 850 + i * 35, p50: 1640 + i * 12 + (i % 3) * 55, p90: 2780 + i * 46 })) };

// 90 synthetic days ending the day before "now" (26 Oct), weekends busier, with the equal window before it for the comparison.
const day = (offset: number) => new Date(Date.UTC(2026, 9, 26 - offset)).toISOString().slice(0, 10);
const dailyUnits = (offset: number) => { const weekday = new Date(`${day(offset)}T00:00:00Z`).getUTCDay(); return 180 + (weekday === 0 || weekday === 6 ? 90 : 0) + (offset % 7) * 6; };
const dailySeries = Array.from({ length: 90 }, (_, i) => { const offset = 89 - i + 1; const units = dailyUnits(offset); return { bucket: day(offset), units_sold: units, transactions: Math.round(units / 3), gross_revenue: units * 900, net_revenue: units * 880, revenue_by_currency: { INR: units * 900 } }; });
const earlierUnits = Array.from({ length: 90 }, (_, i) => dailyUnits(i + 91)).reduce((sum, units) => sum + units, 0);
const dailySales = { industry: "fashion", granularity: "day", lookback_days: 90, current_bucket: "2026-10-26", currency: "INR", currencies: ["INR"],
  previous_period: { period_start: day(180), period_end: day(91), units_sold: earlierUnits, transactions: Math.round(earlierUnits / 3), gross_revenue: earlierUnits * 900, currency: "INR", revenue_by_currency: { INR: earlierUnits * 900 } },
  series: [...dailySeries, { bucket: "2026-10-26", units_sold: 40, transactions: 13, gross_revenue: 36000, net_revenue: 35200, revenue_by_currency: { INR: 36000 } }] };

const now = "2026-10-26T08:00:00Z";
const boardCard = (i: number) => ({ sku_id: codes[i], sku_code: codes[i], product_name: `Review SKU ${i + 1}`, variant: null, group: ["good", "mid", "low"][i], speed: { units_per_week: 50 - i * 10, units_90: 600, faster_than_pct: 90 - i * 40 }, trend_pct: [12, 0, -18][i], history: weekly.slice(0, 8).map((units, w) => ({ week: date(w), units: Math.round(units / 30) })), forecast: Array.from({ length: 8 }, (_, w) => ({ week: date(8 + w), p10: 30, p50: 45, p90: 62 })), cover_days: 20, advice: { state: i === 0 ? "act" : "none", kind: i === 0 ? "purchase_order" : null, text: i === 0 ? "Order 140 units this week" : "No action needed", note: "Stock lasts 20 days", urgency: i === 0 ? "high" : null, more_actions: 0, decision_id: null } });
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

const finding = (key: string, label: string, severity: string, count: number, autofix: string | null, sample: object[]) => ({ key, label, severity, count, why_it_matters: "Synthetic review fixture: this check would skew the forecast.", how_to_fix: "Synthetic review fixture: correct the source file and re-import.", sample, autofix });
const dataQuality = { critical: 1, warnings: 1, issues_found: 2, health_score: 72, grade: "Needs review", checks_run: 8, fixable_automatically: ["dedupe_sales"], findings: [finding("duplicates", "Duplicated sales rows", "critical", 3, "dedupe_sales", codes.slice(0, 3).map((code, i) => ({ sku_code: code, sold_on: date(i), quantity: 4 + i, copies: 2 }))), finding("no_inventory_record", "SKUs without a stock record", "warning", 2, null, [])] };
const connector = (key: string, name: string, status: string, connected: boolean, extra: object = {}) => ({ key, name, category: "erp", availability: "live", summary: "Synthetic review fixture connector.", feeds: ["sales", "inventory"], auth_fields: [{ key: "api_key", label: "API key", type: "text", required: true, secret: true }], icon: "plug", accent: "teal", status, connected, supports_sync: connected, last_sync_at: connected ? now : null, ...extra });
const catalog = { connected: 1, total: 3, live: 3, groups: [{ category: "erp", label: "Accounting & ERP", connectors: [connector("tally_prime", "Tally", "connected", true), connector("zoho_books", "Zoho Books", "error", true, { error_message: "Synthetic review fixture: token expired." }), connector("odoo", "Odoo", "disconnected", false)] }] };
const webhookEndpoints = [{ id: "review-endpoint", url: "https://review.test/webhooks/sanket", enabled_events: ["forecast.completed", "alert.created", "decision.approved"], is_active: true, description: "Synthetic review fixture", last_delivery_at: now, failure_count: 2, created_at: now }];
const webhookDeliveries = [{ id: 1, endpoint_id: "review-endpoint", event_type: "forecast.completed", event_id: "evt_review_1", status: "succeeded", attempt_count: 1, response_status: 200, response_body: "ok", payload: { run_id: "synthetic-review" }, delivered_at: now, next_retry_at: null, created_at: now }, { id: 2, endpoint_id: "review-endpoint", event_type: "alert.created", event_id: "evt_review_2", status: "failed", attempt_count: 3, response_status: 502, response_body: "Bad gateway", payload: { alert_id: "review-alert-1" }, delivered_at: null, next_retry_at: now, created_at: now }];
const digestConfig = { enabled: false, recipients: [{ phone: "+910000000000", name: "Review owner", role: null }], send_hour: 8, timezone: "Asia/Kolkata", min_confidence: 60, max_items: 5, include_alerts: true };
const digestDelivery = { provider: "console", configured: false, detail: "Synthetic review fixture: delivery is off." };
const digestPreview = { digest: { tenant_name: "Review", industry: "fashion", currency: "INR", items: [], open_alerts: 1, total_units: 60, total_value: null, more_count: 0, generated_at: now, empty_reason: null }, body: "Synthetic review digest\nOrder 60 units of REVIEW-001", characters: 52, would_send: false, recipients: digestConfig.recipients, delivery: digestDelivery };
const subscription = { id: "review-subscription", plan_id: "review-growth", status: "active", current_period_start: "2026-10-01T00:00:00Z", current_period_end: "2026-11-01T00:00:00Z", cancel_at_period_end: false };
const plans = [{ id: "review-growth", display_name: "Review Growth", tier: "growth", base_price_cents: 4900000, billing_interval: "month", included_quotas: { skus: 1000, seats: 5 }, overage_rates_cents: {} }, { id: "review-scale", display_name: "Review Scale", tier: "scale", base_price_cents: 14900000, billing_interval: "month", included_quotas: { skus: 10000, seats: 25 }, overage_rates_cents: {} }];
const industryOverview = { industry: "fashion", kpis: { active_skus: 5, validated_signals: 2, active_weather_signals: 1, validated_regulatory_signals: 0, active_price_signals: 3, validated_supply_signals: 1, logistics_disruption_signals: 7, competitor_price_signals: 2, batches_total: 40, batches_released: 30, batches_in_quarantine: 6, batches_non_conforming: 4, batches_expiring_in_90_days: 2, batches_expiring_critical_30_days: 1, active_regulatory_signals: 1 }, top_categories: [{ category: "Shirts", count: 3 }, { category: "Kurtas", count: 2 }], forecast_horizon_weeks: 12, active_models: ["Chronos"] };
const batches = [{ id: "review-batch-1", sku_id: "REVIEW-001", lot_number: "LOT-REVIEW-1", ndc_code: "00000-000-01", expiry_date: "2026-11-20", quantity_remaining: 1200, cold_chain_required: true }, { id: "review-batch-2", sku_id: "REVIEW-002", lot_number: "LOT-REVIEW-2", ndc_code: null, expiry_date: "2027-01-10", quantity_remaining: 300, cold_chain_required: false }];

const reviewScenario = (name: string, label: string, horizon_total: number) => ({ name, label, horizon_total, weekly_path: [], narrative: "Synthetic review scenario", drivers: [] });
const savedHybridRun = { run_id: "synthetic-review", horizon_weeks: 12, completed_at: now, series_count: 3, result: {
  industry: "fashion", horizon_weeks: 12, generated_at: now, validation_status: "unvalidated_scenario", alerts_generated: 0, data_source: "chronos_zero_shot",
  trend: { industry: "fashion", score: 0.2, volatility: 0.1, sample_count: 12, by_kind: {}, drivers: [], horizon_days: 84, as_of: now },
  explanation: { median_shift_pct: 0.007, band_change_pct: 0.1, baseline_band_mean: 20, adjusted_band_mean: 22,
    drivers: [{ source: "google_trends", kind: "search_interest", series_key: "google:kurta", contribution_pct: 0.007, signal_score: 0.5 }] },
  scenarios: { pessimistic: reviewScenario("pessimistic", "Pessimistic", 980), base: reviewScenario("base", "Base", 1200), optimistic: reviewScenario("optimistic", "Optimistic", 1420) },
} };

const reviewWhy = { title: "Why order 140 units?", sku_code: "REVIEW-001", product_name: "Synthetic review SKU", variant: null, group: "good",
  lead: "You'll run out in about 9 days, but new stock takes 14 days to arrive.", speed: "Sells about 28 a week, faster than 85% of your SKUs.",
  working: [{ label: "Expected sales in the next 42 days", units: 180 }, { label: "Stock you already have", units: -40 }, { label: "Order now", units: 140, total: true }],
  facts: ["Sales rose 12% over the last 4 weeks"], readiness_reasons: [],
  warehouses: stores.map((name, i) => ({ name, available_units: 20, weekly_units: 10, cover_days: 14, status: i ? "low" : "healthy" })), other_actions: [], flags: [], decision_id: null, run_id: "synthetic-review",
  hybrid: { shift_pct: 0.7, message: "Trend signals moved every SKU by the same +0.7%. This has not been proven to improve accuracy.", drivers: savedHybridRun.result.explanation.drivers } };

export function installPlanningFixture() {
  apiClient.defaults.adapter = async config => {
    const url = config.url ?? "";
    let data: unknown;
    if (url.endsWith("/why")) data = reviewWhy;
    // Quick actions search. Must come before the /products/:id branch, which would swallow /products/search.
    else if (url.includes("/products/search")) {
      const q = String(config.params?.q ?? "").toLowerCase();
      const productName = (id: string) => products.find((p) => p.id === id)?.name ?? "";
      data = {
        skus: skus.filter((s) => s.sku_code.toLowerCase().includes(q) || productName(s.product_id).toLowerCase().includes(q)).slice(0, 5)
          .map((s) => ({ id: s.id, sku_code: s.sku_code, product_id: s.product_id, product_name: productName(s.product_id), is_active: true })),
        products: products.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 5)
          .map((p) => ({ id: p.id, name: p.name, external_id: p.external_id, category: p.category, sku_count: skus.filter((s) => s.product_id === p.id).length })),
      };
    }
    else if (/\/skus\/[^/]+$/.test(url)) data = skus.find((s) => url.endsWith(`/${s.id}`)) ?? skus[0];
    else if (/\/products\/[^/]+$/.test(url)) data = products.find((p) => url.endsWith(`/${p.id}`)) ?? products[0];
    else if (url.includes("/skus")) data = skus;
    else if (url.includes("/products")) data = products;
    else if (url.includes("/inventory/overview")) data = overview;
    else if (url.includes("/inventory/warehouses")) data = { warehouses: stores.map((name, i) => ({ code: name.toLowerCase(), name, raw_names: [name], kind: "unconfirmed", available_units: 300 - i * 100, inbound_units: 5, sku_count: 5, needs_stock: 2, overstocked: 1, unknown: i, as_of: "2026-10-26T00:00:00Z" })) };
    else if (url.includes("/inventory/cost-analysis")) data = costAnalysis;
    else if (url.includes("/financial/impact")) data = financialImpact;
    else if (url.includes("/roi/summary")) data = roi;
    else if (url.includes("/trends/company/catalogue")) data = { items: [], total: 0, limit: 30, offset: 0 };
    else if (url.includes("/trends/company")) data = trends;
    else if (url.includes("/forecasts/generate")) data = { rows: forecast.rows.map((r) => ({ ...r, sku_id: "REVIEW-001", p10: Math.round(r.p10 / 10), p50: Math.round(r.p50 / 10), p90: Math.round(r.p90 / 10) })) };
    else if (url.includes("/alerts/rules")) data = rules;
    else if (url.includes("/buying-sheet")) data = { generated_at: now, forecast_run_id: "synthetic-review", forecast_completed_at: now, state: "ready", reason: null,
      coverage: { sheet_skus: 5, forecast_skus: 5, stock_skipped: 0, missing_variant: 0 }, settings: { winning_count: 2, moderate_count: 3 }, horizon: 45, sample_data: false,
      winning: [], moderate: [], in_production: [], slow_moving: [],
      summary: { units_to_make: 640, demand: 1200, from_stock: 460, from_on_order: 100, surplus: 0, articles_to_make: 3, colours_to_make: 5, sold_out_sizes: 2, low_sizes: 1,
        unknown_sizes: 0, cost: null, cost_currency: null, sizes_missing_cost: 4, cost_reason: "missing_cost" } };
    else if (url.includes("/decisions")) data = decisionScreens.has(screen) || new URLSearchParams(location.search).get("decisions") === "open" ? decisions : emptyDecisions;
    else if (url.includes("/forecast/hybrid/runs/latest")) data = { run: new URLSearchParams(location.search).has("saved") ? savedHybridRun : null };
    else if (url.includes("/forecasts/average-sales")) data = { status: "unavailable", limitations: [], rows: [] };
    else if (url.includes("/forecasts/board")) data = { state: "ready", reason: null, run: { id: "synthetic-review", completed_at: now, horizon_weeks: 12, source: "chronos_zero_shot" }, advice: { updated_at: now, current: true, blocked_reason: null, forecast_too_old: false }, summary: { order: 1, move: 0, excess: 1, needs_check: 1 }, groups: { good: { count: 1, cards: [boardCard(0)] }, mid: { count: 1, cards: [boardCard(1)] }, low: { count: 1, cards: [boardCard(2)] }, new: { count: 0, cards: [] } }, hidden_no_stock_no_sales: 0 };
    else if (url.includes("/forecasts/latest")) data = { forecast, refresh: null, stale: false };
    else if (url.includes("/forecasts/confidence")) data = { run_id: "synthetic-review", portfolio_confidence: 35, scored: 5, skus: codes.map((code, i) => ({ sku_id: code, sku_code: code, confidence: [28, 42, 38, 71, 63][i], band: i < 3 ? "low" : "moderate", actionable: false, reasons: ["Synthetic review fixture"], deductions: [] })) };
    else if (url.includes("/analytics/sales/client-reports")) data = { status: "unavailable", report: null };
    else if (url.includes("/analytics/sales/summary")) {
      const bucket = { units_sold: 80, gross_revenue: 48000, net_revenue: 48000, transactions: 20, returns: 0, period_start: "2026-07-01", currency: "INR", revenue_by_currency: { INR: 48000 }, revenue_delta: null, units_delta: null };
      const current = { ...bucket, units_sold: 10, gross_revenue: 6000, net_revenue: 6000, transactions: 2, period_start: "2026-10-01", revenue_by_currency: { INR: 6000 } };
      data = { industry: "fashion", as_of: now, currency: "INR", currencies: ["INR"], today: current, week: current, month: current, year: bucket };
    }
    else if (url.includes("/analytics/sales/branch-skus")) data = { location: "review-north", total: 1, offset: 0, limit: 25, skus: [{ sku_id: "REVIEW-001", sku_code: "REVIEW-001", product_name: "Review linen shirt", variant: null, units_sold: 40, gross_revenue: 24000, currency: "INR", returns: 1, group: "good" }] };
    else if (url.includes("/analytics/sales/branches")) data = { noun: "warehouse", branches: [
      { code: "review-north", name: "Review North", gross_revenue: 24000, units_sold: 40, currency: "INR", revenue_by_currency: { INR: 24000 }, share: 50, change_pct: 8 },
      { code: "review-south", name: "Review South", gross_revenue: 14400, units_sold: 24, currency: "INR", revenue_by_currency: { INR: 14400 }, share: 30, change_pct: -4 },
      { code: "review-west", name: "Review West", gross_revenue: 9600, units_sold: 16, currency: "INR", revenue_by_currency: { INR: 9600 }, share: 20, change_pct: null },
    ], unassigned_records: 0 };
    else if (screen === "SalesAnalytics" && url.includes("/analytics/sales/timeseries") && config.params?.granularity === "month") data = { granularity: "month", current_bucket: "2026-10-01", currency: "INR", currencies: ["INR"], series: [
      { bucket: "2026-07-01", gross_revenue: 10000, units_sold: 17, transactions: 4 },
      { bucket: "2026-08-01", gross_revenue: 14000, units_sold: 23, transactions: 6 },
      { bucket: "2026-09-01", gross_revenue: 18000, units_sold: 30, transactions: 8 },
      { bucket: "2026-10-01", gross_revenue: 6000, units_sold: 10, transactions: 2 },
    ] };
    else if (url.includes("/analytics/sales/timeseries")) data = config.params?.granularity === "day" ? dailySales : { granularity: "week", current_bucket: "2026-10-26", currency: "INR", currencies: ["INR"], series: weekly.map((units, i) => ({ bucket: date(i), units_sold: units })) };
    else if (screen === "SalesAnalytics" && url.includes("/analytics/sales/top-products")) data = { industry: "fashion", period: config.params?.period ?? "year", products: codes.map((code, i) => ({ sku_id: code, sku_code: code, product_name: i < 3 ? "Review linen shirt" : "Review cotton kurta", units_sold: [30, 20, 15, 10, 5][i], gross_revenue: [18000, 12000, 9000, 6000, 3000][i], currency: "INR", returns: 0 })) };
    else if (url.includes("/analytics/sales/top-products")) data = { industry: "fashion", period: config.params?.period ?? "month", products: codes.map((code, i) => ({ sku_id: code, sku_code: code, product_name: i < 3 ? "Review linen shirt" : "Review cotton kurta", units_sold: 900 - i * 140, gross_revenue: 810000 - i * 126000, currency: "INR", returns: i === 1 ? 4 : 0 })) };
    else if (url.includes("/inventory/coverage")) data = coverage;
    else if (url.includes("/data-quality/report")) data = dataQuality;
    else if (url.includes("/integrations/catalog")) data = catalog;
    else if (url.includes("/webhooks/endpoints")) data = webhookEndpoints;
    else if (url.includes("/webhooks/deliveries")) data = webhookDeliveries;
    else if (url.includes("/notifications/whatsapp/preview")) data = digestPreview;
    else if (url.includes("/notifications/whatsapp")) data = { config: digestConfig, delivery: digestDelivery };
    else if (url.includes("/industry/context")) data = { code: "fashion", display_name: "Fashion & Apparel", is_gxp: false, default_horizon_weeks: 12, audit_level: "standard", forecast_models: ["Chronos"], optimization_models: ["Newsvendor"] };
    else if (url.includes("/billing/subscription")) data = subscription;
    else if (url.includes("/billing/config")) data = { configured: false, key_id: null };
    else if (url.includes("/billing/plans")) data = plans;
    else if (url.includes("/billing/usage")) data = { period_start: now, period_end: now, meters: { forecast_runs: { used: 12, limit: 50, pct: 0.24 }, skus: { used: 820, limit: 1000, pct: 0.82 }, seats: { used: 4, limit: null, pct: 0 } } };
    else if (/\/(fashion|electronics|pharma|agrocenter|hardware)\/overview/.test(url)) data = industryOverview;
    else if (url.includes("/pharma/batches/expiring")) data = { count: batches.length, batches };
    // Only the Settings screen gets locations, so other screens keep their reference composition.
    else if (screen === "Settings" && url.endsWith("/locations")) data = { network: { allocation_ready: false, transfers_ready: false, missing: ["No warehouse is defined"] }, locations: ["Bandra Flagship", "Indiranagar Flagship", "Mumbai Central Warehouse"].map((name, i) => ({ id: `review-location-${i}`, code: `L${i}`, name, kind: "unconfirmed", parent_location_id: null, lead_time_days_from_parent: null, is_active: true })) };
    else if (url.includes("/planning/config")) data = { calendar: { fiscal_year_start_month: 4, period: "weekly", week_start: "monday", horizon_weeks: 12 }, rules: { min_history_weeks: 8, default_service_level: 0.95, review_cadence: "weekly" } };
    else if (url.includes("/invites")) data = { seats_used: 2, seats_total: 5, invites: [{ id: "review-invite", email: "planner@review.test", role: "analyst", status: "pending" }] };
    else if (url.includes("/forecasts/ml-health")) data = { status: "ok" };
    else if (url.includes("/alerts")) data = alerts;
    else throw new AxiosError("Synthetic review: this source is unavailable", "ERR_BAD_RESPONSE", config, undefined, { config, status: 503, statusText: "Unavailable", headers: {}, data: { detail: "Synthetic review source unavailable" } });
    return { config, status: 200, statusText: "OK", headers: {}, data };
  };
}
