# Forecast reliability: Standard and Hybrid — design

Date: 2026-12-01 · Status: approved in chat ("Approve all") · Scope: ML service, backend hybrid, smart import, two UI lines.

## Why

On SANKET Dev Tenant (fashion, 34,370 sales lines, 1 May → 27 Oct 2026) both the
Standard refresh and the Hybrid run failed on 1 Dec. Four causes were confirmed
against the data and the service logs:

1. **Stale-origin guard.** `/forecast` rejected any forecast whose history did not
   end last week (`_validate_model_output`): 422 "Sales history does not reach the
   requested forecast origin". Chronos had already forecast 1,119 SKUs.
2. **Partial final week.** The last bucket (week of 26 Oct) held 2 days of sales
   (507 units vs ~1,900 normally) and was treated as a full week: a fake 74% drop
   as the model's latest point, plus a false zero for ~440 SKUs.
3. **Hybrid hid the reason and had no route around missing history.** It turned
   every ML error into "ml-api unreachable", and it is the ML baseline times one
   industry-wide Google Trends multiplier, so it failed whenever Standard failed.
4. **SKU upload broke the link to sales.** Smart import switched on "group
   pieces" for a fashion file with a description column and replaced the file's
   own SKU code column with a derived code; `parse_variant` read
   "Name - Colour / Size" as colour = name. 1,199 named duplicates had no sales;
   the 1,199 sales SKUs had no name, price, colour or size.

## Design

### ML service (both models)

- **Bridge the gap.** A live forecast starts this week. When history ends earlier,
  the model forecasts from the last complete week through the missing weeks and the
  bridged weeks are dropped. The response and run metadata carry
  `bridged_weeks` and the true `history_end`. A backtest (`history_end` given)
  bridges to its own cutoff the same way.
- **Cap.** More than `max_history_gap_weeks` (26) weeks without sales → 422 that
  names the last sales week.
- **Partial last week.** A weekly last bucket with fewer distinct selling days than
  the median week is dropped before eligibility and context; the gap bridge covers it.
- **`estimate_missing` (Hybrid only, requires `scenario_baseline`).** Per SKU:
  - ≥ 8 weekly observations → model forecast, basis `history`;
  - 1–7 → model forecast from the short history, basis `short_history`;
  - none → comparable-SKU estimate, basis `comparable_skus`: peers from the same
    product, else category, else the whole catalogue, at least 3 forecast peers;
    P50 = peer median per week, P10/P90 = 10th/90th percentile of peer P10/P90.
  - No sales in the workspace at all → 422: trend signals give direction, not units.
  Standard is unchanged: history only, 8-week minimum.

### Backend

- Hybrid sends `estimate_missing: true` and fails with the ML service's real reason
  in plain words (422 detail, unreachable, timeout, auth, busy).
- Each hybrid series carries `basis` (+ `peer_scope`, `peer_count`); the result
  carries `coverage` counts, `first_forecast_week` and `bridged_weeks`.

### UI

- Hybrid hero: one coverage line and one gap line.
- Standard forecast: gap line next to "History used".

### Smart import

- Derive a variant SKU only when the file has no SKU column of its own.
- `parse_variant` reads a two-part "Name - Colour / Size" description.

### Dev-tenant repair (approved)

One RLS-scoped transaction on sanket-dev: copy description, price, colour and
size from the named duplicates onto the sales SKUs matched by the real code, then
deactivate (not delete) the duplicates and the 160 style-level rows.

## Tests

ML: gap bridge, cap, partial-week trim, each estimate level, no-sales workspace,
API contract (`estimate_missing` needs `scenario_baseline`). Backend: hybrid error
passthrough and basis labels. Smart import: SKU column kept; "Colour / Size" parsed.
Live: Standard refresh and Hybrid run on SANKET Dev Tenant, checked in the UI.
