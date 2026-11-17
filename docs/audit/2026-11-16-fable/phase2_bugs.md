# Phase 2 — bugs and correctness of every forecasting path

Audit of 2026-11-16, branch `audit/2026-11-16-fable`, worked on 17 Nov 2026.
Each row says how it was established: **test** (a test that failed before the
fix and passes after), **run** (a harness or script run named in the row),
or **read** (the code path read end to end, with the line that decides it).

## Findings

| ID | Severity | Location | Finding | Effect on customers | Status |
|---|---|---|---|---|---|
| B1 | **High** | `backend/app/services/integrations/shopify_sync.py:87` (`order_to_sale_rows`) | Every Shopify line item was booked as a sale at its original `quantity`. Cancelled orders (`cancelled_at`), test orders (`test: true`), gift-card lines and refunded units were all counted, and `net_revenue` was set to list price, so discounts were lost. | Any shop with cancellations or returns had inflated demand history, so its forecast, buy plan and reorder quantities were too high. | **Fixed (test).** Cancelled and test orders give no rows; gift cards are skipped; refunded units (`refunds[].refund_line_items`) are subtracted; a fully refunded line gives no row; `net_revenue` takes off `discount_allocations` (or `total_discount`) pro rata to the units kept. `tests/test_shopify_demand_cleaning.py` (8 tests). |
| B2 | Medium | `shopify_sync.py` `ingest_orders_incremental` and `ingest_single_order` | Both called `_replace_order_sales` only when the order still produced rows. An `orders/updated` webhook for an order that had since been cancelled or fully refunded therefore left its old rows in place. | Cancelled orders stayed in demand for good once they had been ingested. | **Fixed (test).** Both paths always replace the order's rows, so an empty result deletes them. The poller test was shown failing with the fix stashed. |
| B9 | **High** | `backend/app/services/integrations/woocommerce_sync.py:92` | WooCommerce's REST API returns every order status, and `order_to_sale_rows` checked none, so unpaid (`pending`), `failed`, `cancelled`, fully `refunded` and draft orders were all counted as sales. | Same as B1 for WooCommerce shops: demand inflated by every abandoned or cancelled order. | **Fixed (test).** Those statuses give no rows; plugin statuses such as "shipped" still count. Partial refunds are still not subtracted: the order payload has no per-line refunded quantity, so that needs the refunds endpoint. `tests/test_woocommerce_demand_cleaning.py` (9 tests). |
| B3 | Low | `shopify_client.py:171`, `shopify_sync.py` poller | The 5-minute poller fetches by `created_at_min`, so it never re-reads an older order that was refunded or cancelled later. Only the `orders/updated` webhook carries those changes. | A missed webhook leaves a refund or cancellation uncounted. | Open. Proposal: poll by `updated_at_min` with its own cursor. This changes what the cursor means, so it waits for your go-ahead. |
| B4 | Low | `ml/sanket_ml/data/loader.py:71`, `app/core/calendar.py:21` | Weeks are `date_trunc('week', sale_time AT TIME ZONE 'UTC')`. Uploads store a date-only value as UTC midnight (`file_import.py:491`), so their Mondays stay Mondays. Shopify stores `created_at` with its `+05:30` offset, so an order placed between 00:00 and 05:29 IST on a Monday lands in the previous week. | A few night hours of Shopify demand shift by one week for Indian shops. Small, but the two sources disagree. | Open. Proposal: bucket by the shop's local date (Shopify returns the shop's `iana_timezone`). Needs a stored tenant time zone, which is a schema change. |
| B5 | Medium | `ml/sanket_ml/models` Croston wrapper (statsforecast, `n_jobs=-1`) | On swecha-demo, one Croston worker process raised `MemoryError` and the process pool then waited for ever instead of failing. The harness driver killed it after 300 s with no CPU. | Offline training only (Croston never serves). A training job can hang instead of erroring. | Open. Proposal: pass `n_jobs` from settings (1 on small hosts) and put a timeout on the pool. |
| B6 | Medium | `ml/sanket_ml/models/foundation/chronos.py:55-92` | The zoo's Chronos wrapper sends every series in one sampling call. On 36 SKUs it peaked at 9.15 GB and the process died with an access violation (exit `3221225477`). The serving path already caps series × samples per call (`zero_shot_max_sample_paths`), the wrapper does not. | Offline only. | Open. Proposal: reuse the serving path's batching. |
| B7 | Info | registry | Of 11 registered models on swecha-demo (2 validation origins, 936 shared SKU-weeks): **runs** seasonal naive (WAPE 25.2), ETS (23.4), LightGBM (25.9). **Cannot run here**: TimesFM, Lag-Llama, Moirai (packages not installed). **Cannot run on this data**: N-HiTS and TFT need 104 training weeks; these SKUs have 54-67. **Did not finish**: DeepAR (over 40 min), Croston (B5), zoo Chronos (B6). ADIDA exists but is not registered. | None of these serve customers (see B8). | Recorded; full table in `REPORT.md`. |
| B8 | Medium | `ml/sanket_ml/inference/service.py:120`, `inference/api.py:292` | Trained artifacts load only when their manifest state is `champion`, and no code writes that state. The skill-vs-naive gate (`training/backtest.py:213-239`) computes `beats_naive` but nothing consults it at promotion, because there is no promotion. | The gate cannot be bypassed today only because no trained model can serve at all. The day a promotion path is added, it must check `beats_naive` first. | Open, by design until a promotion contract exists. Proposal in `REPORT.md`. |

## Checked and sound

| Brief item | Evidence |
|---|---|
| 2. Valid quantiles | Serving clips P10 and P50 at 0 and forces P90 ≥ P50 (`zero_shot.py`, the `ForecastQuantiles` assembly). The harness rejects any negative or crossed forecast (`benchmarks/harness/run.py` `_checked`), and every run in this audit passed that check. |
| 3. Censoring when stock data is missing | `censoring_heuristic_when_missing=False` (`ml/sanket_ml/config.py`), so a NULL `in_stock` is never treated as a stockout. Training and serving call the same `correct_censored_demand` (`zero_shot.py:222`, `training/pipeline.py:108`). |
| 4. One week definition | Backend (`app/core/calendar.py:21`) and ML loader (`loader.py:71`) both use UTC Monday weeks; forecasts are dated `W-MON` from the last observed week. B4 is the one exception. |
| 6. ML API down or slow | `hybrid_forecast.py:136-148` handles timeouts, refused connections and HTTP errors, and the run is marked failed (`hybrid_forecast.py:659`) rather than filled in. There is no chunked fan-out in the backend: one request per run, and the ML API batches internally, so there are no silently dropped chunks to find. |
| 7. Ensemble weights | SLSQP with bounds `[0, 1]`, a sum-to-one constraint, and a fallback when the solver fails or returns non-finite weights (`models/ensemble.py:121-126`). The ensemble never serves (B8). |
| 8. Location reconciliation | Branch P50 = share × national P50, so branch P50s add up to the national P50. Branch P10/P90 use multinomial thinning (`location_shares.py:129-136`), not scaled national P90s. |
| 5. Duplicate import (F01) | Per-order replacement (`_replace_order_sales`) is still the only Shopify write path besides the full sync, which replaces the whole Shopify history. |

## Not re-checked in this phase

- 10, the UI honesty items, had their own fixes in earlier commits (`9fef5b8`, `a97bd61`, `8c0baf8`). This phase added one more: the landing page's unmeasured "Forecast accuracy 89.9%" tile (Phase 4, U1).
- WooCommerce partial refunds (B9) and WooCommerce webhooks.

## Commands

```bash
cd backend && .venv/Scripts/python.exe -m pytest tests/test_shopify_demand_cleaning.py tests/test_shopify_sync.py tests/test_woocommerce_demand_cleaning.py -q
```
