# Working Capital Audit demo guide

Open **ROI → Working Capital Audit** from the prospect's own authenticated trial or demo workspace. Use an owner, admin, or analyst account. The upload runs through the workspace's configured private forecast service. The report is returned to the browser after the replay and the upload is released when the request ends.

## Prepare the upload

Download the CSV template from the audit panel. Supply one row per SKU per complete Monday–Sunday week. Use the Monday date in `YYYY-MM-DD` format. The CSV accepts 52 to 104 consecutive weeks per SKU, up to 100 SKUs and 2 MiB. Every SKU must end on the same Monday.

| Column | What to provide |
| --- | --- |
| `sku_id`, `week`, `units_sold` | SKU identifier, week start date, and recorded units sold. Enter zero for a recorded zero. |
| `baseline_order_units` | ERP or Excel order quantity placed each week in the final eight weeks. Enter zero for a week with no order. |
| `opening_stock_units` | Saleable stock at the start of the first evaluation week, eight rows from the end for each SKU. |
| `lead_time_days`, `currency`, `unit_cost` | Supplier lead time in whole days, three-letter currency code, and procurement cost per unit. The CSV needs the unit cost column. A blank value withholds inventory and holding-cost amounts for its currency. |
| `moq`, `shelf_life_days`, `lead_time_std_days`, `stockout_cost_per_unit`, `in_stock_frac` | Optional minimum order, shelf life, supplier lead-time standard deviation, cost per missed unit, and fraction of the week that stock was available. |

SKU-level inputs can appear once per SKU. Use the same value wherever a SKU-level input repeats. Baseline orders are entered in the week they were placed. The audit schedules arrivals for both policies using supplier lead time rounded up to whole weeks.

## Read the report

The audit forecasts the final eight weeks from history available at each origin and runs both policies from the same opening stock with an empty purchase pipeline. Both face the same recorded sales each week. Sanket reviews the order weekly. The simulation values end-of-week stock at the uploaded unit cost and applies the annual carrying rate, prorated to the evaluation period. Working capital released is the difference between the two average on-hand inventory values, reported separately by currency. Missed units and stockout weeks compare the two simulated stock paths against recorded sales.

Historical stockouts can hide demand in the sold-unit figures. Supplier receipt dates, opening orders in transit, and lot-level expiry history are outside this audit input, so the report uses the specified timing assumptions. Bring the prospect's actual ERP order history and supplier costs for an attributable comparison.

## Verification

The backend tests exercise the authenticated upload, size cap, missing forecasts, order timing, fractional inventory, and currency handling. A local smoke run used the pinned Chronos-2 checkpoint and one locked Swecha demo sales series. Eight forecast origins produced 16 forecast rows and a simulated INR report using illustrative order and inventory inputs.
