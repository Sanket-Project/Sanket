# Phase 0 recon — how a forecast is actually made

Audit of 2026-11-16, branch `audit/2026-11-16-fable`. Read from the code at
`e786398` plus the uncommitted working tree (the code that runs locally).
Every claim cites the line that makes it true. Claims first made in the
16 Nov chat plan were re-checked on 17 Nov, except the `trend_signals` row
count, which is marked as the 16 Nov figure.

## The one-paragraph answer

Every forecast a customer sees is **Chronos zero-shot (`amazon/chronos-t5-small`,
20 samples in dev)** run on that tenant's weekly sales history, after a
stockout correction. No trained model, ensemble or external signal touches that
number. The "hybrid" view multiplies it by a hand-set trend factor and is saved
as a labelled scenario, outside decisions and accuracy tracking. Branch numbers
are the SKU forecast times a historical share.

## Data flow, raw order to stored P10/P50/P90

```mermaid
flowchart TD
  CSV[CSV / XLSX upload] -->|file_import.py:896| HS[(historical_sales)]
  SH[Shopify orders, status=any] -->|order_to_sale_rows, shopify_sync.py:87| HS
  WC[WooCommerce] -->|woocommerce_sync.py:256| HS
  HS -->|loader.py:67 — SUM units per SKU per UTC Monday week| P[Weekly panel<br/>gaps inside coverage = 0, observed=0]
  P -->|min 8 weeks, else omitted with reason| E{Eligible?}
  E -->|yes| C[correct_censored_demand<br/>only where in_stock is recorded]
  C --> Z[Chronos t5-small, last 104 weeks, 20 samples<br/>zero_shot.py:262]
  Z --> Q[P10/P50 clipped at 0, P90 ≥ P50<br/>zero_shot.py:288]
  Q -->|service.persist_forecast, RLS-scoped| FR[(forecast_runs + forecast_results)]
  FR -->|ensure_location_split, share_split_v1| LF[(branch forecasts)]
  FR -->|hybrid_forecast.py — hand-set α| HY[(hybrid run, mode=scenario)]
```

Who triggers it:

| Trigger | Code | Request |
|---|---|---|
| Forecasts page (proxy) | `backend/app/routers/forecasts.py:172` `_forecast_via_ml` | `POST {ml}/forecast` with service token |
| Background refresh job | `backend/app/services/persisted_forecasts.py:295` | same, with `refresh_id`; heartbeat every 20 s |
| Explicit backtest | `forecasts.py:140–155` | `force_zero_shot=True`, `history_end=<Monday>` |
| Hybrid scenario | `backend/app/services/hybrid_forecast.py:117` | `scenario_baseline=True`, then the multiplier |

What the ML API does with it: `_forecast_inner` (`backend/ml/sanket_ml/inference/api.py:292–348`)
logs a "zero-shot fallback" and calls `ZeroShotForecaster.forecast` on every
request. The trained-artifact branch loads only manifests whose state is
`champion` (`inference/service.py:120`), and **no code writes that state**
(`grep '"champion"'` finds only the reader). The comment at `api.py:293` says
this is deliberate until a promotion contract exists.

## Models per industry

| Industry | Offline stack (`registry.py:62`) | What serves the forecast |
|---|---|---|
| Fashion | lightgbm, chronos | Chronos zero-shot |
| Electronics | timesfm, chronos, deepar, tft, lightgbm | Chronos zero-shot |
| Pharma | tft, croston, nhits, lightgbm, chronos | Chronos zero-shot |
| Agro | none (no stack defined) | Chronos zero-shot |
| Hardware | none (no stack defined) | Chronos zero-shot |

The registry holds 11 names (`registry.list_all()`): chronos, croston, deepar,
ets, lag_llama, lightgbm, moirai, nhits, seasonal_naive, tft, timesfm.
`models/adida.py` exists but does not register itself, so ADIDA is not
reachable through the registry. `timesfm`, `lag_llama` (needs `gluonts`) and
`moirai` (needs `uni2ts`) are registered but their packages are not installed
in `backend/ml/.venv`, so they cannot run here. The baseline scorecard records
which zoo members run.

All five industries forecast weekly: `_INDUSTRY_FREQ` (`zero_shot.py:142`)
lists fashion, electronics and pharma as `"W"`, and agro and hardware fall
through to the same default.

## The four paths the brief asked about

**(a) CSV/XLSX upload tenant.** Rows land in `historical_sales` through
`file_import.py:896` (and the smart-import and returns paths under
`services/integrations/`). From there the path is the shared one above. The
upload carries stock data only if the file has an availability column. Without
one, `in_stock` is NULL and censoring leaves the series alone
(`censoring_heuristic_when_missing=False`, `ml/sanket_ml/config.py:107`).

**(b) Shopify tenant.** `shopify_client.py:171` fetches orders with
`status=any`. `order_to_sale_rows` (`shopify_sync.py:87–123`) writes one row per
line item with `quantity > 0`. Rows are dated by the order's `created_at`, and
`net_revenue` is set to gross, so discounts are lost. Nothing excludes cancelled
orders, refunds, test orders or gift cards. That inflates demand for any shop
that has them; it is logged for Phase 2 (ingestion correctness). Shopify sync
records no stock availability either, so censoring never runs for these tenants.

**(c) Brand-new SKU.** The loader builds each SKU's panel from its first sale.
A SKU with fewer than 8 weekly observations (`zero_shot_min_observations=8`,
`config.py:116`) is left out and reported in `omitted` with a reason
(`zero_shot.py:236`). There is no analog, category prior or cold-start model;
such a SKU gets no forecast until it has 8 weeks.

**(d) Intermittent SKU.** The serving path has no intermittency classification.
An intermittent SKU gets the same Chronos call as a smooth one. Its zero weeks
stay zero, because the stockout heuristic is off when stock data is missing.
Croston, ADIDA and the Syntetos-Boylan routing exist only in the offline
training code, which does not serve.

## External signals

- The hybrid adjustment uses fixed α per industry (`fusion/quantile_adjuster.py:30–32`:
  fashion 0.22, electronics 0.15, pharma 0.08, default 0.15 elsewhere). It applies
  one industry-wide trend score to every SKU and week. The run is saved with
  `mode="scenario"` (`hybrid_forecast.py:523`), and unvalidated scenarios are
  barred from alerts (`hybrid_forecast.py:168`).
- `ExternalSignalLoader` is constructed in the training pipeline
  (`training/pipeline.py:70`) and never called, so signals are not model features.
- The local `trend_signals` table held 146 Google Trends rows from one day
  (16 Nov count). There is no point-in-time history to replay, so the hybrid
  path cannot be backtested yet.

## Weekly calendar

`historical_sales` is bucketed with `date_trunc('week', sale_time AT TIME ZONE 'UTC')`
(`loader.py:71`), which is Monday 00:00 UTC. Future dates are generated with
`freq="W-MON"` from the last observed week (`zero_shot.py:254–256`). A sale at
02:00 IST on a Monday is still Sunday in UTC and lands in the previous week;
whether that matters is a Phase 2 question (item 4 of the brief).

## Docs versus code

| Claim in docs | What the code or data shows |
|---|---|
| "11 models" | 11 registry names; 3 cannot import here; ADIDA unregistered; none serve |
| Ensemble WAPE 14.20% / 18.42% | Neither figure appears in `docs/` (17 Nov grep); no script or committed result produces them |
| Seasonal naive 22.57% / 25.41% | `docs/AI_STRATEGY.md:85–86`, from `benchmarks.run_offline` on 40 synthetic series; 22.57 is seasonal naive, 25.41 is plain naive |
| Swecha Chronos 13.80% vs naive 41.46% | Not in `docs/`; the brief says it was synthetic. The harness numbers on the `swecha-demo` snapshot are in `baseline_scorecard.md` |
| 12 vs 7 signal connectors | 12 connector instances (`signal_pipeline.py:62–73`) from 10 files; only Google Trends has written rows locally |
| Open-Meteo vs OpenWeatherMap | Open-Meteo (`weather_connector.py`); no OpenWeatherMap code |
| Quarterly vs monthly partitions | Quarterly: `sanket_ensure_quarterly_partitions` in `alembic/versions/0013_auto_partition_maintenance.py`. The 16 Nov chat plan said monthly; that was wrong |

## Data available for evaluation

| Dataset | Real? | Series × weeks | Stock data | Role |
|---|---|---|---|---|
| `swecha-demo` | Unconfirmed; looks generated (9 SKUs in each of 4 categories, no zero weeks, no stockouts) | 36 × 105 | every row | primary local check |
| `sample-ethnicwear` | Looks generated (weekly totals within ±2%) | 480 × 20 | none | short-history check |
| `m5-weekly` | Real (Walmart, via Nixtla mirror) | 2,000 × 277 | none | guards against tuning to one toy set |

There is no confirmed real SANKET customer history and no Shopify-shaped
order fixture in the repo. No data exists for electronics, pharma, agro or
hardware.
