# Sanket forecast-to-working-capital verification

[Week 1 benchmark](../2026-11-18-week-1-forecast-benchmark/README.md) · [Approved Weeks 2–4 design](../../strategy/2026-11-19-forecast-to-working-capital-design.md) · [Working Capital Audit demo guide](../../strategy/2026-11-19-working-capital-audit-demo.md)

## Week 2 held-out model results

The four-week trials used pinned Chronos‑2 and both Timestral sizes, five model-fit origins, two later calibration origins, and two later evaluation origins. Observed sales supply the targets. The table covers the A/B cohort eligible for residual adjustment. The cost scenario starts each replay with zero stock and a one-week lead time. Holding a unit for one week costs one scenario unit and missing one unit costs nine.

| Dataset | A/B evaluation points | Native 80% band coverage | Adjusted coverage | Simulated cost per SKU-week, native → adjusted | Promotion gate |
| --- | ---: | ---: | ---: | ---: | --- |
| [M5, 96-SKU sample](m5-weekly-hybrid.json) | 544 | 78.3% | 80.1% | 43.73 → 43.63 | Passed |
| [Swecha demo, 36 SKUs](swecha-demo-hybrid.json) | 208 | 72.1% | 72.6% | 145.86 → 149.78 | Failed |

At the 26-week production horizon, the Swecha demo supported one evaluation origin. Adjusted A/B cost fell from 47.62 to 45.95 per SKU-week, and coverage rose from 84.3% to 87.6%, farther from the nominal 80%. The trial failed promotion. [26-week CLI report](swecha-demo-26w-hybrid.json)

The gate requires matched evidence from at least two evaluation origins, at least 75% empirical coverage for the nominal 80% band, coverage error within two percentage points of the native band's error, and pinball loss and simulated inventory cost at or below the native forecasts. The model uses held-out coverage as evidence for that dataset and horizon. Promotions require a separate tenant database run and a signed artifact. The offline benchmarks are evaluation reports.

The M5 sample consists of the 96 SKU IDs with the lowest SHA‑256 hashes from the locked panel. Swecha uses all SKUs and has unconfirmed demand provenance. Neither run supplied point-in-time price or festival schedules. The tests exercise publication dates, regional event joins, cold starts, and stockout treatment. Production-sized inference budgets and supplier economics depend on each workspace.

## Train and connect the tenant forecast

From `backend/ml`, use the locked ML environment. The optional Timestral software is pinned in `benchmarks/requirements-timestral.txt`. Install it in the ML environment before using `--timestral`. The standard forecast uses the model revision in the signed artifact and can use Chronos‑2 when Timestral is unavailable.

```powershell
uv pip install --python .venv/Scripts/python.exe -r benchmarks/requirements-timestral.txt
uv run --locked --no-sync python -m sanket_ml.training.train_tenant_hybrid --panel ../../data/benchmarks/snapshots/m5-weekly.panel.parquet --sample-skus 96 --horizon 4 --timestral --report ../../output/m5-hybrid.json
uv run --locked --no-sync python -m sanket_ml.training.train_tenant_hybrid --panel ../../data/benchmarks/snapshots/swecha-demo.panel.parquet --horizon 4 --timestral --report ../../output/swecha-hybrid.json
```

For tenant training, queue a training job from **Workspace → Release admin**. Use the workspace serving horizon, up to 26 weeks, and retain the evidence for its disjoint fit, calibration and holdout windows. The worker signs eligible candidates. With `ML_TENANT_HYBRID_ENABLED=true` on the private ML service, an owner can activate a candidate through Release admin after the server verifies its signature and gate. The training CLI remains available for offline evaluation and scoped diagnostics. Its `--publish` option writes a signed candidate to the configured artifact store while serving still follows the workspace's explicit release pointer. Enable `ML_TENANT_HYBRID_TIMESTRAL_ENABLED=true` only when the deploying entity has verified the terms for the pinned weights and enabled the optional runtime in both worker and inference images. [Release evidence and rollout gates](../2026-11-19-release-admin-readiness.md)

Optional `--plans` CSV columns are `unique_id,ds,known_at,discount_depth,planned_price,store_tier,lead_time_days,category,region`. Supply the first three columns and the known planning fields. Weeks are UTC Mondays, and discount depth is a fraction from 0 to 1. For `--events`, supply `date,known_at,region,event` with event names `diwali`, `pongal`, `eid`, or `wedding`. Use `IN` or `ALL` for a nationwide event and a matching region code for local events. Record actual publication times for each plan revision.

## Planner and demo entry points

Refreshing Forecasts permits an approved tenant model. Its per-SKU adjustment explanation is visible in the forecast details. Refreshing Decisions uses the latest eligible forecast and current stock position. A purchase recommendation includes lead-time safety stock, reorder point, the order-up-to target, MOQ, shelf-life constraints when available, and the forecast adjustment explanation when present. Approval uses the existing supplier PO draft flow. Optional SKU attributes are `lead_time_std_days` or `lead_time_variance_days2`, `shelf_life_days`, and `stockout_cost_per_unit`.

An analyst or operator in a dedicated trial or demo workspace can run the Working Capital Audit under ROI. It measures simulated average inventory value, holding cost, unmet units, and stockout weeks against the submitted ERP or Excel orders. It uses observed sales for both paths, which can understate demand when historical stock was unavailable.

## Verification

The full backend suite passed 1,634 tests. The ML suite passed 193 tests and the frontend suite passed 900. The focused frontend rerun passed 68 tests covering the final forecast refresh, decisions, and audit UI. Frontend typecheck and the production build passed. Frontend lint reported five warnings and zero errors.

Chromium checks exercised the CSV upload at 390, 768, and 1280 pixels. An in-process smoke run used the pinned Chronos‑2 checkpoint across eight audit origins and replayed both order policies using explicitly illustrative order and inventory inputs.
