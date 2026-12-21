# Sanket Weeks 2–4 design

Week 1 established the benchmark and reserved its test origins. Weeks 2–4 connect tenant forecasts to planner decisions and a self-serve audit. Each week has a runnable entry point and a verification gate.

## Week 2 · Tenant forecasting and calibration

Use the pinned foundation checkpoints from Week 1. Reconstruct censored demand within each training fold using recorded availability. Create forward-only foundation predictions and fit per-tenant LightGBM residual quantile models. Use discount depth, planned price, store tier, lead time, and regional festival or wedding-season flags when there is evidence they were available at the origin. Accept dated events with region and publication date, so moving holidays and regional schedules can be supplied accurately. Keep missing covariates explicit.

Compare candidates on paired inventory cost and empirical coverage using only model-selection origins. Restrict Timestral by SKU revenue tier and retain Chronos-2 as the candidate available across tiers. Fit conformal offsets on later residuals held out from training and selection. Measure coverage, width, pinball loss, and inventory cost on a final later split. Use native probabilistic output with an explicit calibration status when evidence is thin. Cold starts may use category history scoped to the same tenant and known at the origin. Record why a SKU is omitted when usable evidence is unavailable.

Publish eligible tenant and industry artifacts through the existing signed artifact boundary. The standard forecast route can load a verified, compatible artifact when enabled. Forecast metadata records the engine, validation sample, calibration status, and supported drivers of the adjustment. The explicit zero-shot route stays available independently. Verify chronology, tenant isolation, ordered nonnegative quantiles, safe sparse-history behavior, and empirical coverage on the frozen validation snapshots before enabling any tenant model.

## Week 3 · Replenishment and purchase orders

Extend the existing decision engine and refresh flow. Compute safety stock and reorder points separately from the order-up-to target. Derive uncertainty from the forecast band and recorded lead-time variance with the approximation documented. Net available and inbound stock, apply MOQ rounding, and cap new units by the estimated sell-through before shelf expiry when shelf life is known. Surface incompatible limits for planner review. Use existing tenant-scoped SKU attributes for optional supplier variability, shelf life, and incremental stockout cost. Preserve legacy inputs and show when an input is assumed or missing.

Use the existing approval flow to produce suggested purchase orders and overstock alerts. Attach the buy quantity, lead-time exposure, and concise evidence to the decision. Verify stock conservation, rounding, horizon, conflicting MOQ and shelf life, and missing-economics cases.

## Week 4 · Self-serve Working Capital Audit

Add a CSV upload under ROI for a prospect's authenticated demo workspace. Provide a template for 12–24 months of weekly SKU sales, uploaded ERP or Excel order quantities, initial stock, supplier lead time, unit cost and currency, and optional availability, shelf life and MOQ. Validate file size, row limits, continuity, and units. Keep each upload isolated to its request or scoped job. Route forecasting through the private ML service and reuse the Week 3 purchasing rule for Sanket's simulated orders.

Replay the uploaded baseline and Sanket over identical held-out weeks with matched opening stock, supplier lead times, recorded sales, and scenario costs. Show the difference in average inventory value, unmet units, stockout weeks, holding cost, and fill rate with the period and assumptions. Keep currencies separate and leave monetary results unavailable where costs are missing. Label figures as simulations on recorded sales. Verify the upload and report end to end and test malformed data and unavailable-source responses.

This uses the existing tenant and planner approval boundaries. It avoids a second planning engine, a public forecast compute endpoint, and a database migration for optional SKU inputs.
