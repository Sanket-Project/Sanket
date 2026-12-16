# SANKET

## From Dashboards to WhatsApp Digest

Product reference and screen-by-screen operating manual

English | 2 November 2026 | Repository baseline 1c618c1 | Frontend package 0.1.0

# Contents

Audience: business owners, buyers, inventory planners, administrators and implementation teams. Package version identifies the repository package; the deployed release is not verified. Local working files are the documentation baseline.

# 1. Scope and navigation

This manual covers every registered application route, the current Dashboard, supporting components, planning and procurement, analytics, configurations and the WhatsApp morning digest. Appendices preserve a source-linked static control and terminology register, endpoint inventory and stored model-field declarations. Marketing-only landing pages are outside the signed-in journey.

Recorded values, forecasts, modeled economics and data-readiness heuristics have different meanings. Missing data is not a measured zero. Source implementation establishes behavior, but does not establish that a deployed integration is configured, a worker is enabled or a message reached a customer.

The workspace shell surrounds the active screen with a top bar and navigation. Plan contains Dashboard, Buying sheet, Decisions, Forecasts and Hybrid Forecasts. Stock contains Products, SKUs, Inventory and Shortage Alerts. Measure contains Trend Analysis, Sales Analytics and ROI Dashboard. Data contains Data Quality, Integrations and WhatsApp Digest. Settings is in the footer. Pharma adds Compliance / GxP Batches.

Additional registered routes include Live Sales, Financial Impact, Billing, Webhooks and Profile. A registered route does not necessarily have a permanent sidebar item. Authentication and onboarding guard the workspace. Query state is scoped to the signed-in identity.

Desktop navigation can collapse with its control or Ctrl/Command + /. Mobile navigation uses a drawer, traps keyboard focus and restores focus to its opener. Escape closes the drawer. A left swipe can close it. Active navigation is highlighted. Build provenance is visible only when the build-stamp flag is enabled.

Navigation badges are not interchangeable totals. The Decisions badge counts loaded open recommendations (sidebar request limit 200). The Shortage Alerts badge is derived from high/critical decisions or cover at or below lead time, rather than the persisted alert count. The Dashboard loads at most 20 open decisions for its primary queue.

Source: frontend/src/App.tsx; frontend/src/components/layout/Sidebar.tsx; frontend/src/components/auth/.

# 2. End-to-end workflow

1. Sign in and complete onboarding: industry, data, baseline, calendar and team. The workspace industry scopes the planning experience.

2. Create or import products and SKU variants, import sales history and stock, or connect a supported source. Preserve matching identifiers, units, dates and currencies. Use explicit location identifiers for branch analysis.

3. Run Data Quality checks. Inspect missing history, incorrect records and assumed inputs before generating a forecast. Review real affected rows before applying a fix.

4. Open Forecasts. Verify the method, source, horizon, saved run timestamp, omissions and uncertainty. Report-based average projections and Hybrid Forecasts scenarios have different interpretations from model forecasts.

5. Review current stock, reservations, inbound supply, supplier lead time and location coverage. A company-wide stock position can hide a local shortage.

6. Review Decisions and Buying sheet. Inspect quantity, supporting reasons, financial assumptions and size-level production requirements before accepting a recommendation or locking work for production.

7. Use the ROI Dashboard to distinguish open opportunity, estimates at approval and observed evidence. Acceptance alone does not demonstrate realized savings.

8. An administrator saves WhatsApp recipients and schedule, examines a fresh preview and optionally sends a real test. The worker builds the morning message from eligible open purchase recommendations and optional open shortage alerts.

Data flow: source import/sync -> tenant and industry records -> quality checks and saved forecasts -> stock coverage and recommendations -> human review and evidence ledger -> digest selection -> message rendering -> configured provider. Refreshing a forecast, accepting a decision and sending a message are separate actions.

# 3. Dashboard: every current panel

Route: /workspace. The current Dashboard renders PlanningBriefDashboard. Desktop places Forecast snapshot beside Best selling products, followed by Stock actions beside Inventory snapshot. Narrow screens stack panels. Header actions are View latest insights and Refresh brief.

## Forecast snapshot

What it is: recorded weekly sales beside saved future demand estimates. Customer value: shows what sold and what demand may arrive next, with the evidence needed to judge readiness.

What happens: Open forecast navigates to Forecasts. Refresh brief invalidates planning queries, refreshes top products and requests a forecast refresh. Run status distinguishes saved, stale, refreshing, generating, queued, waiting and failed states. A failed reload can retain an explicitly labeled last saved result. If there is no saved result, service failure shows no substitute prediction.

How it works: requests a 12-week forecast summary and 84 days of sales grouped by week. Rows are summed by forecast date across SKUs. Expected demand adds P50 values and shows units over the actual returned horizon. The comparison uses preceding recorded weeks and is unavailable when comparable history is insufficient. Recorded history uses complete Monday-Sunday UTC weeks. Chart units are units / week.

The shaded range adds per-SKU P10 and P90 estimates. It is not a calibrated portfolio interval. No forecast available asks the customer to upload sufficient history; missing history is not silently replaced.

## Best selling products

What it is: a list of up to five products ranked by items sold before returns. Customer value: identifies the products contributing the most units for the selected period.

What happens: change Best-seller period to request a new ranking. Loading products, Product sales unavailable with Retry products, and No sales recorded for this period are separate states.

How it works: salesAnalyticsApi.topProducts(period, 5) supplies the ranking. This measures product units, not margin or net returns. An empty successful response and a failed source must be interpreted differently.

## Stock actions and the primary recommendation

What it is: the first loaded open decision, with SKU, optional product image, headline, inputs, reasons and actions. Customer value: turns stock and demand evidence into a reviewable action.

What happens: Review order opens Decisions. Accept recommendation calls the acceptance API, reports acceptance into the ROI ledger and refreshes related planning data. An expired recommendation can fail with a conflict; the actual error is shown. Acceptance is not evidence that a supplier order was transmitted.

How it works: decisionsApi.list(status=open, limit=20) supplies decisions and totals. When none exists, the card becomes Review demand and stock. It shows readiness rather than inventing an order. A failed queue explicitly says the queue is unknown, not empty.

## Stockout risk

What it is: the indicator labeled Open items at or below lead time. Customer value: prioritizes replenishment that may arrive too late.

Behavior and calculation: shows Loading, Unavailable or a count. Uses the larger of the returned critical total and the number of loaded open decisions with numeric days_of_cover <= lead_time_days. It is queue-derived, not a full inventory-position count.

## Orders due

What it is: purchase orders and units requiring review. Customer value: gives a quick procurement workload summary.

Behavior and calculation: count uses totals.purchase_orders, falling back to loaded decision length. Supporting quantity uses totals.units_to_order. Source failure is Unavailable, not zero orders.

## Why this is happening / Decision readiness

With a recommendation, every recorded reason is listed. Missing reasons explicitly ask the customer to review inputs. Without a recommendation, Demand history, Forecast signal and Order action show Available, Needs data, None open or Unavailable as applicable. History requires a recorded actual value; forecast readiness requires saved forecast rows. Customer value: makes missing prerequisites visible and preserves a traceable explanation.

## Recommendation footer and financial estimate

The footer shows the recommendation headline or next planning step, days cover, a recorded service-level target and optional Revenue protected. Review order and Accept recommendation appear with an action; otherwise Review inventory and Open forecast are offered. Cover left is shown only with numeric cover. Revenue protected appears only when positive.

Revenue at risk (estimate) uses the returned queue total and means revenue covered if open orders are placed. Missing prices can make the aggregate Unavailable with needs a unit price for every open order. This is modeled value, not realized revenue or profit.

## Data warnings and confidence links

Data warnings and critical data issues link to Data Quality. Low-confidence SKU links open Forecasts. Assumed lead-time notices open Inventory. Quality, confidence and coverage can fail independently. Confidence is a data-quality heuristic, not a held-out accuracy score. The confidence request retrieves at most 100 SKU scores; the low-confidence count includes low and insufficient bands.

## Inventory snapshot

What it is: five rows of SKU coverage and readiness. Customer value: shows short-cover and excess-stock priorities without opening the full inventory table.

What happens: switch At risk, Overstock or All stock; open a SKU link; choose Review inventory. Loading, unavailable and no-matching-stock messages remain distinct.

How it works: At risk includes critical and low status; Overstock includes excess. Sorts by cover_days ascending with unknown last, then takes five rows. Columns: SKU, Cover, Stock risk, Confidence. Status labels: Critical, Low cover, Overstock, Enough stock, Needs data. Missing cover is Unknown; missing confidence is Not scored. Confidence is displayed /100 and represents readiness.

Source: frontend/src/components/dashboard/PlanningBriefDashboard.tsx; BestSellers.tsx; InventorySnapshot.tsx; dashboardData.ts.

Figure 1. Dashboard desktop archive, 2 November 2026

Reading key: 1 navigation at left; 2 main planning content; 3 supporting panels at right.

Historical reference, not a live build verification: docs/audit/2026-11-02-dashboard-priority/dashboard-1280-light.png. Markers identify reading regions; compare current labels with the narrative.

# 4. Forecasts and forecast subcomponents

## Demand Forecasts - /workspace/forecasts

What it is: a forecast screen with selectable report-based and model approaches. Customer value: distinguishes transparent arithmetic from model-based estimates and exposes the actual saved run.

What happens: choose Forecast method, select an industry-dependent horizon, refresh, download and open Run details. The model screen includes confidence and a searchable SKU board. If the methods request fails, the error offers access to the model forecast; failure does not justify a synthetic result.

Summary tiles: SKUs forecast counts SKUs in the saved run; Not forecast identifies omitted SKUs; Horizon shows the actual saved horizon in weeks; Model shows the source reported by the service. Run details contains Model and How uncertainty is shown. ForecastRunStatus exposes freshness and generation state.

Industry presets: agrocenter 8/13/26/52 weeks (26 recommended); electronics 4/12/26/52 (12); fashion 4/8/12/26 (12); pharma 13/26/52/104 (52); hardware 8/16/26/52 (16). Recommendations are UI guidance, not guarantees of forecasting performance.

## Forecast SKU board

What it is: a filtered, paginated board of SKU-level evidence and advice. What happens: choose a summary category, search product/SKU, page results, inspect history/forecast sparklines, read advice and open Why this advice?. Download list exports the board. Freshness determines Update advice or Refresh forecast availability.

Customer value: moves from portfolio demand to individual items requiring attention. How it works: the board loads ranked SKU evidence; no recent sales produces an explicit unavailable state. SKU cards show the last four weeks versus the four before, advice and additional-action count. WhyDialog and LocationForecastView expose evidence and local context. Exact child control labels are in Appendix A.

Summary filters are Order now, Move between warehouses, Too much stock and Needs checking. Sales-speed groups are Good (fastest sellers), Mid (steady sellers), Low (slowest sellers) and Too new to rank (under four weeks of sales). See all opens a group; group pages show 24 SKUs per page. The chart legend distinguishes Past sales, Forecast and Likely range. These group names describe the board's ranking, not a promise of future sales.

Why this advice? contains How we got to this number (signed quantity components and total units), Also suggested, What shaped this forecast (facts and readiness reasons), By warehouse and flags. Warehouse columns are Warehouse, In stock, Sold per week and Lasts. Missing rates show No data; missing cover shows Unknown. See the full chart expands recorded and forecast units/week. Forecast by warehouse loads location-forecast data only when opened. Open in Decisions appears when an associated decision exists. These disclosures preserve the path from advice to source evidence.

## Average-sales projection

What it is: a report-based point estimate. Controls: Projection horizon, Search projected SKUs and pagination. Tiles: Projected units, Projection window and Method / Average rate. Sections: Coverage and assumptions; SKU estimates.

How it works: reported units / source days x future days. Fractional units are planning averages. Stock cover pools locations; open store estimates for local coverage. Customer value: simple, inspectable arithmetic. This is not a model forecast and does not supply a model uncertainty interval.

## Hybrid Forecasts - /workspace/forecasts/hybrid

What it is: a Trend-fused scenario. Enter Forecast horizon (weeks), from 1 to 52, and inspect read-only Industry scope. Run and review Scenario by SKU. Customer value: explores assumed demand changes while keeping exploratory results distinct from operational forecasting.

Scenario bands have unvalidated coverage. Operational alerts are explicitly disabled for unvalidated scenarios. Use validated forecasts and current stock for ordering decisions. Exact run controls and result labels are preserved in the component register.

Source: frontend/src/pages/Forecasts.tsx; HybridForecasts.tsx; frontend/src/components/forecast-board/; frontend/src/components/charts/AverageSalesProjection.tsx.

# 5. Decisions, procurement and ROI

## Decisions - /workspace/decisions

Title: What to order, and why. What it is: auditable recommendations with quantity, urgency, reasons, inputs and economics. Customer value: supports a human buying decision rather than an unexplained number.

Summary cards: Orders to place includes units; Capital committed estimates the commitment if all orders are accepted; Working capital vs. old policy models the difference versus buying P90 demand weekly; Revenue at risk covered estimates demand current stock cannot cover. Cost/price omissions suppress unsupported totals. Network setup requirements are surfaced independently.

Controls: Decision status, Sort, editable Units to order where offered, acceptance, dismissal dialog and expanded workings. Expanded panels include Explain this decision and Get industry advice. Accepted, unexpired purchase orders may expose SupplierDraft. A draft is not proof of supplier transmission. AI assistance is a requestable feature, not proof that an AI provider is configured. Errors say This is not an empty queue.

## Buying sheet - /workspace/buying-sheet

What it is: company-wide production planning by article, color and size. Customer value: translates forecast demand into a practical size-level work list.

Controls: horizon, Search SKU or article, tabs Winning, Moderate, In Production and Slow-Moving. Planning filters include Broken sizes only and Has orders; Moderate additionally offers Push. Selected color groups can be locked individually or in bulk. Exports: CSV and Export Daily Procurement Sheet (.xlsx), disabled when the sheet is unready or loading.

Calculation displayed on screen: Net to Produce = Forecast - Current stock - On order. On-order stock lowers net production but does not clear a current Broken Size. All figures are company-wide units. Partial totals include known values only. Uncalculable sizes show a reason and are excluded from export; exclusion does not mean nothing to buy. Missing size/color is grouped under Not specified.

Generated and Forecast timestamps expose freshness. Coverage warnings compare forecast SKUs with sheet SKUs. Missing forecast links to Forecasts; other readiness failures link to Integrations. Demonstration articles are labeled Sample data when applicable.

Buying-sheet horizons are 30, 40 or 45 DAYS, distinct from model forecast horizons in weeks. The matrix columns are Color, Measure, size columns and Total. Standard size order begins XS/S/M/L/XL/XXL, followed by additional sizes. Planning rows are Sold / month, Current stock, selected-Day Forecast and Net to Produce; Slow-Moving shows Sold / month and Current stock. Forecast display rounds upward for consistency with production calculations. Red marks Broken size, amber Low stock. Blank No such SKU differs from No recorded stock, No forecast, Forecast too short and Stock out of date. A partial total is labeled (partial); an unknown total says Not known.

## Mark in production

What it is: an article/color production lock. Choose targets and complete Mark in production; Cancel or Lock for Production. The lock removes these from the daily procurement sheet until unlocked or received. Customer value: avoids repeated production planning for work already underway.

Selection keys combine product ID and color. LockDialog handles individual or bulk targets and requires Expected completion, a date no earlier than today. Lock for Production stays disabled until a date is provided. InProductionTable exposes release/receipt actions. In Production remains visible even when other sheet calculations are not ready. Exact dialog inputs and table controls are listed in Appendix A.

In Production columns are SKU, Article, Color, Sizes locked, Total, Locked, Expected and Actions. Locked records include date and actor; Expected can carry Overdue. Unlock releases the lock; Mark Received opens Mark received confirmation before the receipt-state action. Do not infer that releasing a production lock by itself creates a supplier invoice or physical stock receipt outside the documented service behavior.

## ROI Dashboard - /workspace/roi

Title: Value from your decisions. What it is: an evidence ledger, default 90 days. Controls: Ledger window 30/90/180/365 days and expandable evidence rows; a ManagementReport component is also present. Customer value: separates potential value from approval estimates and outcomes.

Tiers: opportunity, estimated_at_approval and observed. Statuses: Estimate, Measured, Not measurable yet. Each metric supplies label, basis, unit, evidence count and optional record details. Currency values can remain separate by currency. Derived - not additional identifies nonadditive measures. There is no grand total of unlike measures.

An approved order freezes an estimate against the prior P90-cover policy. Savings require orders, receipts and sales evidence; approval alone is not an outcome. Missing evidence remains Not measurable yet. The empty ledger links to Review the decision queue and explains the evidence requirement. The returned caveat remains visible.

Source: frontend/src/pages/Decisions.tsx; BuyingSheet.tsx; ROIDashboard.tsx; frontend/src/components/buying/; backend/app/services/roi.py.

# 6. Products, SKUs and Inventory

## Products - /workspace/products

What it is: the product catalogue above individual SKU variants. Customer value: gives downstream sales and stock records stable commercial identities. Controls include search, filters, sorting, catalogue view, creation/import, images, export, cleanup and confirmed selected/all deletion as implemented in the page and nested components.

Products use productsApi, skusApi, shared import validation and the product image store. Use the import template and inspect required-column and row-validation feedback. Exact field names, create dialogs and cleanup subcomponents are preserved in Appendix A. Opening an entry navigates to ProductDetail.

Product Catalogue cards: Total products counts this catalogue; Active counts products with active status; Categories counts distinct categories; Pre-launch counts products with pre-launch status. Search products matches name, brand and category. Status values include Active, Seasonal, Clearance, Pre-Launch and Discontinued. Category and Status filters combine with search; Catalogue view switches Grid/List. Selection supports records on the current page, with pagination controlling the visible set. New Product / Single Product includes Product Name, Brand, External ID and Subcategory. Delete All Products / Delete Everything and Delete Selected Products are separate confirmations; they are not ordinary filtering controls.

## SKU Catalogue - /workspace/skus

What it is: variant-level identities and planning attributes. Cards: Total SKUs, Active SKUs, Long-lead SKUs (over 45 days) and Average margin. Missing margin is not zero. Customer value: makes lead-time and economic inputs visible before ordering.

Search code, name or external ID; filter All/Active/Inactive; sort; switch catalogue view; import; open a SKU; use confirmed deletion for selected/all records. A failed query says the catalogue is unavailable, not empty. An empty catalogue asks for import; no search matches asks for adjusted filters.

## ProductDetail and SkuDetail

Routes: /workspace/products/:id and /workspace/skus/:id. What they are: entity-specific records reached from catalogue entries and SKU links. Customer value: lets the customer verify a summarized measure against its underlying item. Exact entity controls, tabs, editable fields and evidence panels are indexed in Appendix A. Current screenshots require a real matching record ID; no example ID is presented as a customer record.

Product details shows product identity/photo, Product attributes and SKUs under this product. View all SKUs opens the catalogue. SKU table columns are SKU, Status, Price, Margin, Lead time and Safety stock. Summary cards: SKUs with active count; Average margin with priced-SKU coverage; Average lead time in days with input coverage; Total safety stock in units with configured-SKU coverage. Missing price/cost, lead time or safety stock produces an explicit unavailable explanation. SKU-load failure says the product may still have SKUs. Remove photo is separate from Delete this product? / Delete product confirmation.

SKU details has identity/photo, active-state toggle, confirmed Delete SKU and SKU attributes. Key figures: Unit cost, Selling price, Gross margin, Lead time, Min. order qty, Safety stock and Reorder point. Gross margin = (price - cost) / price; it needs both values. Lead time uses days, stock thresholds use units, minimum quantity applies per purchase order. Missing values show their specific reason rather than zero. Demand forecast for this SKU supports a Forecast horizon control and run action; Expected demand chart shows units per week. Choose a horizon and run a forecast if none exists. The page requests a forecast and filters the result for the selected SKU; a chart does not imply other SKU records were updated by an edit here.

## Inventory - /workspace/inventory

What it is: stock positions across SKUs and locations. Cards: Stock in scope (SKUs and stock-position count); Available units (after reservations); Arriving units (open inbound). Customer value: shows where stock exists and how commitments affect availability.

Controls: Search stock by product/SKU/store; Location; Attention; Sort; Previous/Next pagination; Import warehouse stock; confirmed selected/all stock deletion. Re-import updates an existing SKU/store position. Use the same store names as sales history. A failed request does not establish an empty position.

Cover and confidence come from different datasets and may be unavailable independently. Company-wide cover can hide location shortages. Regional sales require explicit mapping, never a guessed region from a store name.

Source: frontend/src/pages/Products.tsx; Skus.tsx; detail/ProductDetail.tsx; detail/SkuDetail.tsx; Inventory.tsx.

# 7. Alerts, trends, sales and financial exposure

## Shortage Alerts - /workspace/alerts

Title: Stock risks. Cards: Critical risks (requires action now), Warning signals (review this week), Open alerts (awaiting review). Filter Resolution status and Severity; inspect and resolve available alerts. Customer value: preserves operational risk review separately from a forecast heuristic. A query failure explicitly says This is not an all-clear. Persisted alerts have their own status/severity and can be counted independently in the digest.

## Trend Analysis - /workspace/trends

Title: Understand demand for your products. Controls: Trend views, Product, SKU, Period 28/56/84 days; regional filters State and District. Choose a state before a district. Company sales reports selected and preceding equal-period units, Change in sold units, Uploaded sales units by date and top-SKU leaders. A change needs a nonzero prior period.

External market interest shows matched term/products, relative interest /100, source, capture date and the reported geography. It measures search interest, not customer sales or market growth. Refresh market interest queues or observes a refresh and polls saved evidence for a bounded period. Missing source data is never estimated.

Regional sales needs explicit state/district location mapping. District evidence appears only when the source reports that district; state/city observations keep their reported level. Telangana has all 33 districts in the reference; other state references may be partial. Customer value: compares actual business demand with contextual evidence without mixing their meanings.

## Sales Analytics - /workspace/sales-analytics

Cards: Sales (before returns); Items sold (Before returns); This month (vs same days last month); Average order value. Customer value: explains observed performance, timing and product/location contributions.

Sales over time supports grouping, chart type, Sales amount/Items sold and expanded chart. Top selling products has its own period choice. BranchSales compares only source-identified locations and reports unassigned records. Mixed currencies suppress invalid combined amounts/comparisons; no locations are fabricated.

Today live feed shows Sales before returns, Items sold and Sales records, with returns information where available. Sales-record count is not automatically order count. Dates, ranges and update times remain part of the interpretation; live-feed times are local. Loading and retry states are separate from zero sales. Confirmed sales deletion is a distinct destructive action.

## Live Sales - /workspace/live-sales

Real-time order activity from connected Shopify. Cards: Revenue today, Units sold today, Orders today, Last sale. Sections: Units - last 24 hours (hourly volume), Recent orders. Customer value: a near-term activity view. Uses the store currency. No store connected differs from service failure; no sale yet makes Last sale unavailable.

## Financial Impact - /workspace/financial

Title: Revenue at risk & inventory costs. Select Horizon. Cards: Revenue at risk, Excess inventory cost, Total financial impact. Holding vs. stockout exposure includes Annual holding cost, Stockout exposure, Combined impact. Revenue at risk by SKU supplies detail.

Revenue at risk = (P90 - P50 demand gap) x unit price. Calculations require relevant forecasts, stock, costs and prices. Totals can be separated by currency. The annual cost table initially shows up to 20 SKUs. Missing exposure is not zero exposure. Customer value: quantifies planning trade-offs with explicit assumptions, not realized losses.

Source: frontend/src/pages/ShortageAlerts.tsx; TrendAnalysis.tsx; SalesAnalytics.tsx; LiveSales.tsx; FinancialImpact.tsx.

# 8. Data Quality and Integrations

## Data Quality - /workspace/data-quality

Title: Is your data good enough? Cards: Dataset health, Critical, Warnings, Auto-fixable. Health is a heuristic; success tone starts at 90, warning at 40 and danger below 40. Findings distinguish Critical, Warning and Note, explain forecasting impact and show affected sample rows. Customer value: identifies what to fix before trusting a planning result.

Re-run checks refreshes the audit. The AI summary is an optional explanation surface. An automatic fix first previews affected rows; confirmation applies the action with its preview token. A zero-row preview says Nothing left to fix here. Successful application reports rows removed. Inspect rows before confirming: fixes can delete data. Every check passed means implemented checks passed, not guaranteed forecast accuracy.

## Integrations Hub - /workspace/integrations

What it is: connector catalogue, uploads and connection requests. Customer value: brings actual source evidence into the product and exposes failed syncs. Start with Needs attention and Connected sources; search and filter category/status. Open a connector for supported upload/sync/setup/disconnect operations.

Shopify setup includes Store domain and Admin API access token. Metadata shows Store, Industry, Last sync and Result. Uploads choose What are you importing? and apply parsing/validation. Follow the exact required/optional-column template for that importer. A connector listed in the catalogue is not proof of working live access. Disconnect has a confirmation dialog. Credentials and private records must be masked in screenshots.

## File-analysis and import review subcomponents

Selecting a file begins analysis, not automatic import. The uploader can identify tables and header rows; Analyze selected rows requests a manual header selection and Suggest mapping for this table requests assistance for one table. Field mapping remains reviewable. Sales Date interpretation offers unambiguous source dates, Day / month / year or Month / day / year. Source preview shows actual sampled rows. Review excluded rows and source warnings opens detail drawers; ambiguous review rows require Include as detail or Exclude.

Mapping provenance distinguishes AI-generated / Model estimate, Human-confirmed format, Header match and Unmapped / unsupported. These are different evidence levels. Currency of prices can use Workspace default, INR or USD. Remember confirmed format in this workspace after a successful import is a deliberate choice, not an automatic promise of future correctness. Review SKU-creation consent when offered; viewer role cannot import. Import remains blocked while analysis/validation is incomplete, a request is pending, errors remain or permission is insufficient. Successful imports show Import result and may offer Re-import; review the reported inserted/skipped rows rather than assuming every source row became a new record.

Retail V2 files use a schema-specific preview and confirmation token. Preview shows schema, row count and validation errors; confirmation is blocked until errors are resolved. A successful preview reports tenant-reference/financial checks, then explicit confirmation imports it. This flow is separate from legacy mapping. Customer value: prevents source interpretation, AI suggestions or duplicate/replayed uploads from being mistaken for an already-approved data change.

SmartImport can plan multiple files with one card per file. Review destination and field mappings, proposed table/header rows, after-preview samples and excluded rows. Size-code review preserves original codes in the SKU: recognized letter sizes may map automatically; numeric/range/source-specific codes require review. Search/filter size codes, override where appropriate or Reset to detection. Update preview after changing mappings; a stale preview must not be mistaken for the reviewed import. Import all ready files acts on ready cards, not failed or unresolved files. AI-unavailable plans explicitly say header rules only. Customer value: reviews a multi-file data preparation plan before any import mutation.

Source: frontend/src/pages/DataQuality.tsx; Integrations.tsx; frontend/src/utils/csvImport.ts.

# 9. WhatsApp Digest: screen and settings

Route: /workspace/notifications. Sidebar: WhatsApp Digest. Title: The morning digest. On desktop, Recipients and When and what are beside Preview. Buying sheet email is an additional section. Narrow screens stack the panels.

## Delivery status banner

Delivery is not connected yet means the selected provider resolves to console. The live-data preview still works; console renders/logs but returns success=False. Customer value: supports preparation while explicitly exposing unavailable transmission. Configured means a non-console provider is selected with required settings; it does not prove device delivery.

## Recipients

Enter Phone and Name (optional), press Add, remove numbers with their Remove action, then Save settings. Draft edits remain local until saved. API accepts at most 20 recipients; phone maximum 32 characters, name 120, role 60. The UI creates role=null; API records can carry role metadata.

Numbers normalize to E.164. Ordinary Indian entries have +91 added by default; malformed numbers are rejected server-side. Customer value: routes the same operational brief to designated owners/buyers. Saving and testing require an administrator.

## When and what

Controls: Send the daily digest; Send at; Minimum confidence; Items per message; Include open shortage alerts. Defaults: disabled, send_hour=8, timezone=Asia/Kolkata, min_confidence=50, max_items=5, include_alerts=true. Hour range 0-23; confidence 0-100 (slider steps 5); item count 1-20. The timezone is displayed with the hour; this WhatsApp form has no separate timezone editor.

Customer value: controls when the message is considered and how many recommendations appear. Below-threshold recommendations stay in the app. Empty days are skipped by the scheduled worker rather than presented as an all-clear.

## Save settings and Send me today's digest

Save settings is enabled only when the draft differs from saved configuration. PUT /notifications/whatsapp persists the tenant configuration. The test action posts confirm=true to /notifications/whatsapp/test and uses SAVED configured recipients, not automatically the signed-in user's number. Save new numbers before testing. The UI disables the test button when the draft recipient list is empty, but the request itself still reads server configuration.

API callers can provide a single to override; the UI does not. A test success means at least one provider result succeeded, not that all recipients received/read the message. Failed provider results surface a delivery error. This button is a real outward transmission when configured.

## Preview

What it is: a message bubble with live-built body and character count. Customer value: lets the customer inspect content without transmission. GET /notifications/whatsapp/preview uses saved settings and active industry. Editing sliders does not pass draft settings to the preview. Saving does not explicitly invalidate the preview query in this snapshot; reopen/reload after saving to inspect a fresh result.

The preview distinguishes Building the preview, Preview unavailable / Retry preview and a completed message. would_send checks enabled + nonempty digest + recipients. It does not verify credentials, scheduled hour, worker state or actual delivery. Missing eligibility shows a reason. Preview is not a delivery receipt.

Source: frontend/src/pages/Notifications.tsx; frontend/src/api/notifications.ts; backend/app/routers/notifications.py.

# 10. WhatsApp Digest: records, formatting and worker

## Selection and priority

The builder reads tenant/industry-scoped Recommendation records with status=open, kind=purchase_order, expires_at absent or future, confidence >= saved minimum. Other decision kinds and expired/accepted/dismissed recommendations do not enter this purchase list. When include_alerts is true, it counts matching open ShortageAlert records.

Sort order: critical, high, normal, low; within urgency, descending revenue_protected. SKU codes come from tenant-owned SKUs, with abbreviated ID fallback when missing. All eligible units, values and missing-value counts are calculated before max_items truncates the visible list. more_count is the eligible remainder kept in the app.

## Every rendered element

Greeting: Good morning, tenant name. Heading: displayed order count to place today. Each item: urgency icon and SKU code, Order N units, Why, optional Protects or Frees up amount, and a confidence warning below 60. Footer elements: more-in-app count when needed, total at stake or missing-value notice, open shortage alert count when present, Reply STOP to pause these messages, and SANKET signature.

Reason preference: numeric cover and supplier lead time; otherwise a demand_trend reason; otherwise forecast demand exceeds stock on hand. A cover <= lead time explicitly says stock runs out before the supplier timing. Confidence below 60 triggers the warning even if it passes a lower configured threshold.

Value preference: revenue_protected, otherwise working_capital_released. Positive values are displayed; absence of both marks the order unvalued. Any unvalued eligible order suppresses total_value and asks the customer to add costs/prices. Totals cover all eligible recommendations before truncation, not just visible blocks. INR uses rupees, L and Cr; other currencies use currency code and grouped whole values.

The implementation carries one digest currency and updates it while traversing recommendations. Verify mixed-currency data before interpreting a combined total; a reconciled mixed-currency digest is not established here.

An alert-only digest is not empty. A wholly empty digest renders an explanatory preview and warns that an empty queue does not establish adequate stock. Scheduled sends skip it. A confirmed manual test can still send that rendered empty message; the manual endpoint does not apply the scheduled-empty suppression.

## Scheduling and duplicate suppression

The leader-replica worker considers enabled tenants with recipients during their configured LOCAL HOUR. It checks local.hour == send_hour, not an exact minute. Invalid timezone logs a warning and falls back to UTC. An outage missing the entire eligible hour does not imply later catch-up that day.

The worker uses tenant sessions, builds the digest, skips empty content and sends to saved recipients. When at least one provider result succeeds, notifications.whatsapp_last_sent_on becomes the local date. Partial success suppresses another scheduled tenant send that day, including failed recipients. If no recipient succeeds, the date is not stamped and later ticks in the eligible hour may retry. One tenant's failure is logged without stopping other tenants.

## Providers and delivery semantics

Meta Cloud needs WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID. Twilio needs account SID, auth token and a sender. Missing credentials choose console, which never transmits and reports failure. Provider result fields include to, success, provider, provider_message_id, error, sent_at and body. Text truncates to 4096 characters.

HTTP/API success is not a device-delivered or read receipt. Meta supports template payloads, but scheduler and UI test calls do not supply a template name in this snapshot. Approved-template scheduled delivery is an unverified deployment dependency, not a documented guarantee.

The STOP footer is exact message behavior; it alone does not demonstrate a connected inbound STOP handler. Verify inbound provider routing before promising automatic opt-out. An administrator can pause sending by disabling Send the daily digest and saving.

Source: backend/app/services/notifications/digest.py; whatsapp.py; backend/app/workers/whatsapp_digest.py.

# 11. Buying sheet email

On the notifications screen, Buying sheet email is separate from WhatsApp. It sends procurement today's Excel sheet; when the sheet cannot be built, the email explains why. Customer value: lets buyers receive the daily procurement artifact without opening the application.

Controls: Send the daily buying sheet; Email recipients (up to five comma-separated addresses); Email send hour; Email timezone; Save email settings; Send test email. Client validation checks address syntax and timezone. Provider status and server worker enablement are exposed separately. A saved schedule cannot send if the server worker is off.

Scheduled email makes one attempt each day at or after the local hour. Failed sends are not automatically retried. This differs from WhatsApp's matching-hour/date-stamp behavior. The email test sends only to the signed-in account email, unlike the WhatsApp test.

Evidence fields: Last attempt, Last successful send and last status. Status labels distinguish Sent, Sending - delivery is not yet confirmed, Not delivered, Email is not configured, Delivery is uncertain; check before sending again, and Pending - delivery is not yet confirmed. An uncertain state is not an invitation to resend blindly.

Source: frontend/src/pages/Notifications.tsx; backend/app/workers/buying_sheet_send.py; backend/app/services/buying_sheet_send.py.

# 12. Supporting screens and access

## Settings - /workspace/settings

Cards/sections: Display Name; Account Details; Password & Security; Workspace Details; Subscription; Workspace Industry; Email Notifications. Identity fields include email, user ID, tenant ID and role. Industry exposes code, display name, horizon, audit level and catalogued forecasting/optimisation approaches. Customer value: verifies account and workspace context.

Email Notifications toggles Forecast ready, Shortage alerts and Batch expiry warnings are SAVED IN THIS BROWSER. They do not change what the server sends. Use WhatsApp Digest and Buying sheet email for their server-side schedules.

The Network card confirms warehouses, branches and delivery lead times for advisory allocation/transfers. Columns are Name, Kind (Unconfirmed/Warehouse/Store), Supplied by, Lead time (days) and Active. Stores can choose an active warehouse and 0-365-day lead time; valid lead-time edits save on blur, other controls save on change, then refresh planning state. Read Allocation ready, Transfers ready, missing prerequisites and Location split incomplete warnings. Sales without location show their unassigned share or Unknown. Empty locations asks for a location/store/branch column in imported sales or stock. Customer value: avoids inferring a warehouse network from unconfirmed location names.

## AI assistance, review and communication subcomponents

AI assistance settings explain that DeepSeek receives only enabled data categories. Import data sharing and per-feature switches require Save AI settings; owners/admins can change them. Manage saved import formats opens reusable confirmed mappings. Unavailable AI settings or policy-blocked assistance is shown explicitly. These settings govern assistance; they do not make AI output authoritative source facts.

DataChat offers read-only answers about sales, inventory, catalogue, trends and saved forecasts. Questions stay in the current session. Ask question / Send question requires at least three characters (maximum 1500); Cancel question stops a pending question, Clear/Clear conversation removes local exchanges. Successful answers are labeled AI-generated and link to allowed source pages. No-data and unavailable responses remain explicit. Customer value: makes evidence easier to find without silently changing it. Component presence does not imply it is mounted on the current Dashboard; use the actual parent screen in Appendix A.

ScenarioAssistant's Describe a what-if interprets text into reviewable assumptions. Interpret assumptions does not apply them or run the scenario. Inspect numeric evidence spans and unresolved items, then Apply reviewed assumptions. The customer must still review controls and choose Run simulation. AI interpretation failure leaves manual controls usable.

ManagementReport offers Download ROI PDF and, where permitted, Review report email. Preview includes report label, as-of time and attached PDF; a preview token identifies the reviewed artifact. SupplierDraft is available under eligible accepted decisions, shows approved quantity/currency, and requires a verified supplier contact rather than inferring one. WhatsApp text is read-only and copyable; generating or editing a draft does not send it.

ReviewedEmail collects Verified recipient email, Subject and Message body. The review checkbox confirms recipient, message, figures and attachments before Confirm and send email becomes available. Editing recipient/subject/body clears confirmation. User-edited drafts are labeled and are not engine-verified. Sent and ambiguous states block another send; an uncertain delivery requires review. SMTP unavailability, failure and permission/source changes have distinct status messages. This reviewed email workflow is separate from daily buying-sheet email and the WhatsApp digest.

CommunicationPreferences is Language and weekly email: account preferences follow the user, while approved engine facts come from the current workspace. Summary language, timezone and opt-in settings depend on workspace administrator enablement for AI, weekly summaries and aggregate sharing. Save communication preferences persists changes; next planned summary and last-delivery state appear when available. TLS SMTP and a durable queue are separate dependencies surfaced as unavailable when missing. These controls are separate from browser-only Email Notifications and WhatsApp's daily schedule. Exact options and switch wording are in Appendix A.

Summary languages are English, Hindi, Telugu and Tamil. The opt-in is Email me a weekly planning summary every Monday. Timezone and Local delivery hour (0-23) determine the account's planned summary timing. This weekly summary is distinct from daily buying-sheet delivery and the daily WhatsApp schedule.

## Profile - /workspace/profile

Account profile surface. Use the displayed profile controls to inspect/update the account. Exact fields and actions are in Appendix A; profile edits do not imply tenant notification changes.

## Billing - /workspace/billing

Cards: Current subscription, Current period usage, plans and Standard Web Checkout with Billing email. Loading/retry is separate for subscription, usage and plans. Cancel subscription? requires Cancel at period end confirmation. Customer value: visibility of subscription limits and payment actions. Screen presence does not establish live payment configuration.

## Webhooks - /workspace/webhooks

Active Integrations lists configured endpoints; Real-time Deliveries opens payload inspection. Add Webhook Endpoint accepts Endpoint URL (HTTPS only) and Description. Signing Secret Generated reveals newly generated signing material; keep it private. Delivery Inspector shows Event Trigger, Status, Attempt Count / 5, Response Status and Delivery detail. Copy controls and confirmed endpoint deletion support administration. Customer value: event integration and traceable delivery troubleshooting.

## GxP Batches - /workspace/pharma/batches

Pharma-only compliance screen. Read available batch records and use the actual filters/actions catalogued in Appendix A. The client industry guard and server scope enforcement prevent describing this as an available non-pharma workflow. Batch management does not by itself certify regulatory compliance.

Expiry window controls the expiring-batches request. Table columns include Lot Number, NDC, Expiry, Qty Remaining, Cold Chain and Action. The section reports batches expiring within the selected number of days. QA release opens Confirm QA Release before calling the release API; inspect the lot and its recorded evidence before confirming. Loading batches and Batch expiry unavailable / Retry batches do not establish an absence of expiring stock. Customer value: focuses review on time-sensitive pharmaceutical inventory and makes a release action explicit.

## Access and recovery

/login uses Workspace, Email and Password with Google sign-in when configured. /forgot-password requests Email address; /reset-password uses New password and Confirm new password. /accept-invite collects Full name, Password and Confirm password; it is public because the account may not yet exist. Valid configuration, tokens and permissions govern success.

## Onboarding - /onboarding

Protected first-run setup composes StepIndustry, StepData, StepBaseline, StepCalendar and StepTeam. Team controls list/create/revoke invitations using email and role; users can continue without inviting where offered. The onboarding gate protects normal workspace use until setup is complete. Exact form text and nested controls are included in Appendix A.

Calendar controls include Fiscal year starts, Planning period and Week starts on. Forecast horizon (weeks) allows 1-104. Planning rules include Min. history (weeks), 0-520; Service level target, 0.50-0.999; Review cadence. These settings express planning assumptions and minimum eligibility, not measured achieved service. Their field validation prevents out-of-range entries. Review baseline before adopting a planning policy so future comparisons are understood in the context of that policy.

## Legal and missing routes

/terms and /privacy expose legal text. Root redirects to login. The catch-all says Page not found instead of silently redirecting an unknown URL. Legal text belongs to its actual page; this manual does not replace the legal documents.

## Retained industry dashboards

Agrocenter, Electronics, Fashion, Hardware and Pharma dashboard implementations remain in source and are indexed in Appendix A with their child cards. They are reference implementations, not separate Dashboard routes in the current App.tsx. The current workspace Dashboard renders PlanningBriefDashboard. Do not treat historical industry layouts as the active dashboard.

# 13. Data model and configuration interpretation

Tenant owns workspace context, industry and settings. Tenant isolation uses PostgreSQL row-level security and tenant-scoped sessions. Roles separately govern administrative mutations; WhatsApp configuration and real tests require admin.

Product groups an item; SKU identifies a sellable variant. Costs, prices, lead time, identifiers and variant attributes determine calculation eligibility. Sales observations, stock positions, available-after-reservation units and inbound quantities are different measures.

Forecast runs have source/model metadata, horizon, dates and SKU-level rows. Recommendations preserve kind, status, inputs, reasons, quantity, urgency, economics, currency, confidence and expiry. Alerts have independent lifecycle/severity. Production locks track article/color work. ROI separates opportunity, approval estimates and observed evidence.

WhatsApp settings live in Tenant.settings[notifications][whatsapp]. The send date is notifications.whatsapp_last_sent_on. Browser-only Settings preferences do not configure these server schedules. Appendix B provides declared model fields and router endpoints; declarations do not imply every field is user-editable.

# 14. FAQ and operating guidance

## Why do counts differ?

Loaded decisions, whole-queue totals, stock coverage and persisted alerts have different scopes, request limits and filters. Read each card's source before reconciling counts.

## Is Confidence forecast accuracy?

No. Dashboard confidence is a data-quality heuristic. Measured improvement needs actual evaluation evidence, not a readiness score.

## Does acceptance place an order?

Dashboard acceptance records a decision and ROI estimate. A supplier draft and an externally transmitted supplier order require separate evidence.

## Why did the preview ignore my slider?

It uses saved settings. Save, then reopen/reload for a fresh preview; this source does not explicitly invalidate preview on save.

## Why did no WhatsApp arrive?

Check saved enabled/recipient state, provider credentials, worker availability, local hour/timezone, sent-date suppression, eligible open unexpired purchase recommendations, threshold and optional alerts. Inspect provider errors. would_send is not a delivery test.

## Why is no financial total shown?

Some contributing records lack economics, or currencies cannot validly combine. Missing price/cost is not zero money. The digest withholds totals when any eligible order is unvalued.

## Why are some sizes omitted from export?

Uncalculable sizes show reasons and are excluded. Partial totals include known values; omitted sizes are not confirmed zero production.

## Why are regional numbers unavailable?

Sales needs explicit location mapping. External data keeps its reported geography. The product does not infer a district from store names or state-level evidence.

## How do I pause messages?

An administrator disables Send the daily digest and saves. Verify inbound STOP integration before relying on the message footer as automated unsubscribe.

# 15. Glossary

Available units: stock after reservations. Days of cover: estimated duration stock can support the demand rate used. Lead time: supplier replenishment time; assumed and recorded inputs differ.

P10/P50/P90: lower, middle and upper per-SKU forecast quantiles. Adding SKU quantiles does not create calibrated portfolio quantiles. Horizon: future run span, usually weeks.

Average-sales projection: reported units / source days x future days, a point estimate. Hybrid scenario: trend-fused exploratory projection with unvalidated interval coverage. Broken Size: current buying-sheet size gap; on-order stock does not clear that present gap.

Revenue protected: modeled revenue an order could cover. Working capital released: modeled baseline-policy difference. Neither is automatically realized savings. Heuristic: rule-derived indicator rather than measured future accuracy.

E.164: international plus/country-code phone format. Console provider: log/render-only unsuccessful transmission. RLS: PostgreSQL row-level security. More count: eligible items beyond the visible message limit. Unvalued: an eligible recommendation lacking the economics needed for its value total.

# 16. Screenshot and evidence register

Historical figures are contextual evidence and explicitly dated. Current route captures are pending where listed; no historical image establishes the current deployed state. Capture every route at 1440 x 1000 and 390 x 844, light/dark where useful, with loaded, loading, empty, failed and expanded-dialog states. Record build, date, industry, period and viewport.

Number callouts in the margins and provide a legend: title/navigation, summary cards, filters, primary actions, data table/chart, evidence drawer and state message. Preserve exact UI wording. Use a demo tenant; mask personal numbers, tokens, signing secrets and private records. Capture long tables/drawers in separate readable close-ups.

W-01 PLACEHOLDER: current /workspace/notifications. Callouts: 1 delivery banner; 2 Recipients; 3 Phone/Name/Add; 4 enabled/hour; 5 confidence/items/alerts; 6 save/test; 7 Preview/body/character count; 8 Buying sheet email. Also capture alert-only, empty, unvalued, low-confidence, provider-failure and preview-failure states.

Figure 2. WhatsApp Digest archive, 28 August 2026

Reading key: 1 configuration region; 2 preview region.

Historical reference, not a live build verification: _to_delete/qa_artifacts/ui_audit_2026-08-28/09-whatsapp-digest.png. Markers identify reading regions; compare current labels with the narrative.

Pending live evidence: deployed product version, authenticated tenant values/roles, current screenshots, provider delivery/read receipts, worker enablement, approved scheduled Meta templates and inbound STOP handling. These remain explicit gaps; no runtime-verbatim completeness claim is made without the live assets. The following appendices preserve static labels and declarations to support completion.

# Appendix A. Screen and component control register

Exact discoverable static labels, descriptions, hints, buttons and literal JSX copy from all routed page sources and recursively imported product components follow. Source line numbers let implementers verify terminology. Duplicates within a file are listed once. JSX expressions, conditional concatenations, tenant values, server-generated findings and AI responses require the pending live captures. A static register does not prove runtime-verbatim completeness.

## pages/AcceptInvite.tsx

Data/service modules: @/api/auth

L86: Accept invitation

L100: Full name

L104: Jane Smith

L111: Password

L116: Min. 8 characters

L123: Confirm password

## components/ui/icons.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Button.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Input.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Logo.tsx

L66: SANKET

## pages/Billing.tsx

Data/service modules: @/api/billing

L217: Billing

L217: Manage your subscription, usage, and payment method.

L227: Payment received, activation pending.

L239: Current subscription

L240: Loading subscription

L240: Retry subscription

L292: Current period usage

L293: Loading usage

L293: Retry usage

L320: Loading plans

L320: Retry plans

L387: Enterprise

L388: Custom

L420: Standard Web Checkout

L434: SANKET Supply Chain Optimization Order

L456: Amount:

L460: Billing email

L462: you@company.com

L467: Cancel

L490: Cancel subscription?

L496: Cancel at period end

## components/ui/PageHeader.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Card.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Badge.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/MetricTile.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Modal.tsx

L66: Close dialog

## components/ui/useDialogFocus.ts

L11: void, ref: RefObject

## components/ui/ConfirmDialog.tsx

L22: Confirm

## components/ui/StateViews.tsx

L7: Loading

L12: : variant === "chart" ?

L12: : variant === "table" ?

L16: Couldn

L16: Try again

## components/ui/Skeleton.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/billing/RazorpayCheckoutButton.tsx

Data/service modules: @/api/billing

L41: Standard Checkout Payment

## pages/BuyingSheet.tsx

Data/service modules: @/api/buyingSheet, @/api/export

L29: Retry buying sheet

L83: Buying sheet filters

L84: Search styles

L84: Search SKU or article

L87: Broken sizes only

L88: Has orders

L89: Push

L91: 0 &&

L96: Nothing in production

L99: No matching styles

L103: Sample data: fictional articles for demonstration.

L104: Buying sheet

L104: What to produce today, by article, color and size

L106: CSV

L108: Export Daily Procurement Sheet (.xlsx)

L113: Net to Produce = Forecast − Current stock − On order. Stock on order lowers it, but does not clear a Broken Size.

L114: All figures are units, across the whole company. Partial totals include known values only.

L118: Buying sheet is not ready

L125: sheet.coverage.sheet_skus * .2 &&

L127: Style groups

## components/buying/HorizonToggle.tsx

Data/service modules: @/api/buyingSheet

L7: Forecast horizon

## components/buying/InProductionTable.tsx

Data/service modules: @/api/buyingSheet

L21: Articles in production

L23: Article colours in production

L33: 0 &&

L37: Overdue

L39: Unlock

L40: Mark Received

L44: Mark received

## components/buying/matrixColumns.ts

Data/service modules: @/api/buyingSheet

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/buying/LockDialog.tsx

Data/service modules: @/api/buyingSheet

L26: Mark in production

L27: Cancel

L28: Lock for Production

L31: These leave the daily procurement sheet until you unlock them or mark them received.

## components/buying/MatrixTable.tsx

Data/service modules: @/api/buyingSheet

L15: No recorded stock

L22: No such SKU

L31: Not known

L35: (partial)

L59: Mark in production

L67: Variant replenishment table

L69: Units by article, colour and size

L71: Color

L72: Measure

L74: Total

L82: Push

L83: Check first

## components/ui/FilterBar.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Tabs.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## pages/Dashboard.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/dashboard/PlanningBriefDashboard.tsx

Data/service modules: @/api/decisions, @/api/forecasts, @/api/dataQuality, @/api/salesAnalytics, @/api/inventory, @/api/planningKeys

L146: Dashboard

L166: View latest insights

L188: Forecast snapshot

L189: See what sold each week and what demand is expected next. Future values are estimates.

L191: Open forecast

L194: 0 &&

L198: Forecast service unavailable. Open Forecasts to retry; no substitute prediction is shown.

L201: Expected demand

L214: No change

L229: Stock actions

L251: Planning metrics

L252: Stockout risk

L253: Open items at or below lead time

L254: Orders due

L262: Why this is happening

L270: No supporting reasons recorded. Review the decision inputs before acting.

L275: Decision readiness

L276: No recommendation invented

L279: Demand history

L280: Forecast signal

L281: Order action

L297: No order recommendation is shown because Sanket has not produced an auditable action for this industry.

L301: Cover left

L302: Revenue protected

L307: Accept recommendation

L311: Revenue at risk (estimate)

L315: What the confidence and warnings are made of

L319: Data-quality check failed. Refresh brief to retry.

L320: Data readiness unavailable

L324: Confidence is a data-quality heuristic, not a held-out accuracy score.

## components/dashboard/InventorySnapshot.tsx

Data/service modules: @/api/inventory, @/api/forecasts

L17: Inventory snapshot

L18: Inventory snapshot views

L21: Stock coverage unavailable. Open inventory to retry.

L22: Checking stock coverage…

L24: Recorded stock coverage and data confidence

L25: SKU

L25: Cover

L25: Stock risk

L25: Confidence

L26: item.sku_id === row.sku_id); const status = row.sku_wide.status; return

L30: Data readiness score; not measured forecast accuracy

L33: Review inventory

## components/dashboard/BestSellers.tsx

Data/service modules: @/api/salesAnalytics

L14: Today

L14: This week

L14: This month

L14: This year

L14: All time

L24: Product

L25: Items sold

L26: Sales amount

L26: 0 &&

L29: Best selling products

L29: Ranked by items sold, before returns

L31: Best-seller period

L32: View all

L34: Loading products

L35: Product sales unavailable

L35: Retry products

L36: No sales recorded for this period

L37: Best-selling products

## components/ui/Select.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Table.tsx

L51: (data: T[], columns: Column

## components/sales/KpiTrendCard.tsx

L39: No change

## components/dashboard/dashboardData.ts

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/charts/forecastChartData.ts

L66: point.actual !== null && point.date.slice(0, 10)

L81: Actual

L82: Expected

L83: 80% model interval

L88: Scenario demand

L89: Baseline

L90: Scenario range (P10-P90)

## components/charts/chartInsights.ts

L18: =` and `

L20: point.value

## components/charts/ForecastChart.tsx

L82: No forecast data yet.

L86: Actual and expected demand chart

L89: Recent weekly average

L89: Last four weeks with records

L90: Expected that week

L91: Expected total

L92: Likely range that week

L92: Model estimate, not a guarantee

L99: View

L99: Forecast chart type

L102: Past sales

L103: 0 &&

L103: Future estimates

L127: : chartType === "area" ?

L167: See weekly values

L170: Weekly sales and estimates

## components/charts/ChartTypeSelect.tsx

L6: Chart type

## components/charts/useChartType.ts

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/charts/ForecastRunStatus.tsx

Data/service modules: @/api/forecasts

L23: Saved forecast is out of date. Wait for a successful refresh before using it with your latest data.

## pages/DataQuality.tsx

Data/service modules: @/api/dataQuality

L35: Critical

L36: Warning

L37: Note

L103: Data quality

L104: Is your data good enough?

L105: Bad data beats good algorithms every time. These checks run over your whole dataset and tell you what to fix first.

L106: Re-run checks

L109: Running checks

L109: Retry checks

L113: Dataset health

L116: Warnings

L117: Auto-fixable

L126: Every check passed

L127: No duplicates, no gaps, no missing economics, no stale stock. Your forecasts are running on clean inputs.

L166: Delete rows

## components/ui/Drawer.tsx

L25: Close

## components/ui/EmptyState.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ai/AISummary.tsx

Data/service modules: @/api/ai

L28: AI summary

## pages/Decisions.tsx

Data/service modules: @/api/decisions, @/api/planningKeys

L45: Order now

L46: This week

L47: This cycle

L48: No rush

L160: Loading decisions

L165: Decision engine

L166: What to order, and why

L167: Forecasts turned into purchase decisions, sized against your lead times, service level and stock on hand.

L168: Recompute from latest forecast

L173: Decisions could not be loaded

L173: Retry decisions

L185: 8 &&

L186: Update stock in Inventory

L190: Network setup needed

L192: Set up network in Settings

L198: Orders to place

L199: Capital committed

L199: If you accept every order

L200: Working capital vs. old policy

L200: Modeled difference versus buying P90 demand every week

L200: Needs unit cost for every order

L201: Revenue at risk covered

L201: Demand your stock cannot cover today

L201: Needs unit price for every order

L206: Decision filters

L208: Decision status

L209: Open

L209: Accepted

L209: Dismissed

L211: Sort

L211: Sort decisions

L212: Urgency

L212: Cover left

L212: Revenue protected

L402: vs. old policy

L410: Capital locked up

L416: Capital needed

L417: No unit cost recorded for this SKU

L417: Unavailable

L430: Units to order

L441: Dismiss recommendation

L466: Explain this decision

L466: Get industry advice

L474: Frozen planning inputs

L488: Some saved planning inputs are unavailable. Review the recorded fields below; a complete derivation cannot be shown.

L526: Baseline comparison.

## components/ai/SupplierDraft.tsx

Data/service modules: @/api/client

L37: Prepare supplier draft

L40: WhatsApp text

## components/ai/ReviewedEmail.tsx

L20: Verified recipient email

L21: Subject

L22: Message body

L23: I reviewed the recipient, message, figures, and attachments and confirm sending this email.

L25: Confirm and send email

## components/ai/ArtifactSummary.tsx

L5: AI summary unavailable. The factual artifact remains available.

L7: AI-generated summary

## components/ui/SegmentedControl.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ui/Section.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## pages/detail/ProductDetail.tsx

Data/service modules: @/api/products, @/api/skus

L49: Active

L50: Seasonal

L51: Clearance

L52: Pre-Launch

L53: Discontinued

L111: Product details

L114: Loading product

L116: This product could not be loaded

L116: Retry product

L137: SKU

L138: Status

L139: Price

L140: Margin

L141: Lead time

L142: Safety stock

L151: Delete

L156: Delete this product?

L157: Delete product

L176: This action cannot be undone.

L186: Change photo

L202: Remove photo

L220: External ID

L221: Created

L222: Updated

L228: SKUs under this product

L230: View all SKUs

L233: Loading SKUs

L235: SKUs could not be loaded

L235: Retry SKUs

L237: No SKUs yet

L237: Add SKUs to this product to enable forecasting and inventory tracking.

L241: SKUs

L242: Average margin

L242: No SKU has both a price and a cost

L243: Average lead time

L243: No SKU has a lead time

L244: Total safety stock

L244: No SKU has safety stock set

L252: Product attributes

## pages/detail/SkuDetail.tsx

Data/service modules: @/api/skus, @/api/forecasts

L43: 8w

L43: 26w

L43: 52w

L44: 12w

L45: 4w

L46: 13w

L47: 16w

L129: SKU details

L132: Loading SKU

L134: This SKU could not be loaded

L134: Retry SKU

L160: Delete

L166: Delete this SKU?

L167: Delete SKU

L177: This action cannot be undone.

L187: Change photo

L203: Remove photo

L220: GTIN

L221: External ID

L222: Created

L223: Updated

L228: Key figures

L230: Unit cost

L230: No unit cost recorded

L231: Selling price

L231: No selling price recorded

L232: Gross margin

L232: (Price − cost) / price

L232: Needs a price and a cost

L233: Lead time

L233: No lead time recorded

L234: Min. order qty

L234: Per purchase order

L235: Safety stock

L235: Not set

L236: Reorder point

L241: Demand forecast for this SKU

L242: Latest forecast run for this SKU. The band is the model

L244: Forecast horizon

L251: Expected demand

L251: Units per week

L253: Expected

L253: 80% model interval

L254: 0 &&

L259: SKU attributes

## pages/FinancialImpact.tsx

Data/service modules: @/api/financial

L34: Loading financial impact

L46: Financial impact

L47: Revenue at risk & inventory costs

L48: Quantifies the financial exposure of current forecast uncertainty.

L51: Horizon

L63: safety_stock × 2

L74: Revenue at risk could not be loaded

L74: Retry exposure

L78: Revenue at risk

L78: P90 − P50 demand gap × unit price

L78: No priced forecast in this horizon

L79: Excess inventory cost

L79: Needs unit cost and stock

L80: Total financial impact

L80: Needs the two figures above

L86: Inventory costs could not be loaded

L86: Retry costs

L89: Holding vs. stockout exposure

L91: Annual holding cost

L92: Stockout exposure

L92: Needs unit price and forecast

L93: Combined impact

L93: Needs the two figures beside it

L96: Holding and stockout cost by SKU

L97: SKU

L98: On hand

L99: Source

L100: Estimate

L101: Recorded

L102: Safety stock

L103: Holding cost

L104: Excess holding

L105: Stockout risk

L106: Total

L113: Revenue at risk by SKU

L116: P50 demand

L117: P90 demand

L118: Unit price

L120: Excess cost

L121: Net impact

## pages/Forecasts.tsx

Data/service modules: @/api/export, @/api/periodProjection

L68: 8w

L69: 13w

L70: 26w

L71: 52w

L74: 4w

L75: 12w

L89: 104w

L93: 16w

L108: P10  -  Conservative

L109: P50  -  Expected

L110: P90  -  Optimistic

L140: Demand Forecasts

L140: Expected demand by SKU, with a restrained range showing likely variation.

L141: Forecast methods could not be loaded

L141: Retry methods

L142: Open Chronos model

L146: Forecast method

L147: Average-sales projection

L147: Chronos model

L176: Expected demand by SKU, with a restrained range showing likely variation. Start with the recommendation; open settings only when you need them.

L178: Excel

L179: Signals CSV

L183: Retry forecast

L185: Saved forecast could not be loaded

L195: No external signals applied to this forecast  -  trend and signal adjustment happen only in

L195: Hybrid forecasts

L198: Run details

L203: Model

L207: How uncertainty is shown

L214: Forecast settings

L219: Forecast horizon

L242: No forecast to display

L251: SKUs forecast

L251: SKUs in the saved run

L252: Not forecast

L253: Coverage was not recorded for this run

L255: Horizon

L255: Saved forecast horizon

L261: 0 &&

L262: SKUs not forecast

L263: SKU

L264: Reason

## components/forecast-board/ForecastBoard.tsx

Data/service modules: @/api/decisions, @/api/export, @/api/forecastBoard

L21: Order now

L21: Move between warehouses

L22: Too much stock

L22: Needs checking

L25: Good

L25: your fastest sellers

L26: Mid

L26: steady sellers

L27: Low

L27: your slowest sellers

L28: Too new to rank

L28: under 4 weeks of sales

L40: Past sales

L41: Forecast

L42: Likely range

L57: cards.length &&

L59: No SKUs match.

L76: Back to all groups

L78: Loading SKUs

L78: Retry SKUs

L84: Previous page

L85: Next page

L101: Update advice

L102: Refresh forecast

L103: Go to Forecasts

L135: SKU board could not be loaded

L135: Retry SKU board

L136: Loading SKU board

L139: No recent sales to rank

L140: Go to Integrations

L154: Search SKUs

L154: Product name or SKU

L155: Only SKUs that need action

L156: Download list

L162: Not enough SKUs to compare yet

L163: (all?.cards.length ?? 0) &&

L172: 0 &&

## components/forecast-board/SkuCard.tsx

Data/service modules: @/api/forecastBoard

L25: Last 4 weeks against the 4 before

L30: 0 &&

## components/forecast-board/SkuSparkline.tsx

Data/service modules: @/api/forecastBoard

L17: No sales or forecast yet

L36: 1 &&

## components/forecast-board/WhyDialog.tsx

Data/service modules: @/api/forecastBoard

L15: (units

L29: Stock and sales by warehouse

L31: Warehouse

L32: In stock

L33: Sold per week

L34: Lasts

L49: Forecast by warehouse

L59: 0 &&

L59: How we got to this number

L60: Also suggested

L61: What shaped this forecast

L62: By warehouse

L65: See the full chart

L84: Close

L85: Open in Decisions

L87: Loading explanation

L88: Retry explanation

## components/forecast-board/LocationForecastView.tsx

Data/service modules: @/api/locations

L12: Loading location forecast

L18: Location

L25: 0 &&

L25: Forecast location

L26: All locations

L29: Expected units per location and forecast week. Exact values include the uncertainty range.

## components/charts/ForecastConfidencePanel.tsx

Data/service modules: @/api/forecasts

L13: High

L14: Moderate

L15: Low

L16: Insufficient data

L50: Readiness unavailable

L51: We could not load the readiness scores. Try again to check your forecast inputs.

L52: Try again

L63: No readiness scores yet

L72: Forecast data readiness

## components/charts/AverageSalesProjection.tsx

Data/service modules: @/api/periodProjection

L32: Product / SKU

L36: 0 &&

L37: Store estimates

L45: Units / week

L47: Stock

L48: Est. cover days

L52: Average-sales projection

L53: A constant daily rate from reported period sales. This estimate does not measure seasonal changes, recent trends, or demand hidden by stockouts.

L54: Projection filters

L55: Projection horizon

L58: Search projected SKUs

L59: SKU code or product

L60: Refresh projection

L61: No zero-demand result has been inferred.

L62: Loading projection

L62: Retry projection

L65: Projected units

L65: Eligible SKUs matching the current search

L66: Projection window

L67: Method

L67: Average rate

L67: Reported units ÷ source days × future days. Point estimate only.

L69: Coverage and assumptions

L75: SKU estimates

L75: Fractional units are planning averages. Stock cover pools locations; open store estimates for local coverage.

L81: Previous projection page

L81: Previous

L82: Next projection page

L82: Next

## components/ui/Spinner.tsx

L7: Loading…

## pages/ForgotPassword.tsx

L73: Forgot password form

L85: Email address

L90: you@company.com

L111: Return to sign in page

## components/auth/AuthCard.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## pages/HybridForecasts.tsx

Data/service modules: @/api/hybridForecast

L136: Trend-fused scenario

L136: Hybrid Forecasts

L137: Scenario only: recent signals adjust the historical baseline using hand-set assumptions. These changes have not been validated to improve accuracy and do not generate shortage alerts.

L140: Trend scenario setup

L140: Explore assumed changes to the baseline. Use validated forecasts and current stock for ordering decisions.

L141: Scenario run controls

L142: Forecast horizon (weeks)

L143: Industry scope

L145: Operational alerts are disabled for unvalidated scenarios

L148: Run scenario

L157: Running in the background  -  this can take up to a minute. You can keep working; results appear here automatically.

L162: python -m arq app.workers.forecast_worker.WorkerSettings

L184: Scenario by SKU

L185: Scenario demand

L185: Baseline

L185: Scenario range

L188: Low, median and high scenario

L196: Planners should check Shortage Alerts.

L197: Open shortage alerts

L203: No hybrid projections yet

## components/charts/ScenarioBands.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/signals/TrendPanel.tsx

L36: 0.05 ? "up" : val

L92: Market Trend

L93: No signals available yet.

L108: No signal adjustment applied

L119: 0.05 ? "up" : score.score

L170: Do the signals agree?

L222: Trending Products

L223: What shoppers are into right now

L232: Other things to watch

L233: These can also push demand up or down

L304: · sources disagree

## components/charts/ForecastExplainer.tsx

L34: How to Read These Forecasts

L35: Each SKU gets three numbers, not one

L56: Planner tip:

L57: wide gap

L58: narrow gap

## components/charts/ForecastChangeExplanation.tsx

L100: 0.0005 ? "up" : shift

L154: Uncertainty band

L160: Signals used

L164: Baseline source

L173: Scenario contributions

L174: Assumed change in the median, in percentage points

L237: No material external adjustment

L238: Recent signals were neutral, unavailable, or offset one another.

## pages/industries/AgrocenterdDashboard.tsx

Data/service modules: @/api/industry, @/api/forecasts

L28: Agrocenter & Farm Inputs

L36: Seasonal Input Demand Intelligence

L43: Signal insight

L43: No verified signal narrative is available from this overview. Review the source before acting.

L43: Review trend evidence

L46: Active SKUs

L47: Weather Signals

L48: Regulatory Alerts

L49: Planting Season

L49: The industry overview does not report the planting season yet.

L53: Seasonal Demand Forecast

L53: Expected demand with an 80% model interval

L54: Top Input Categories

L54: Share of active product count

L59: Active Weather Impact Signals

L59: Detailed source signals unavailable

L59: Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence.

L59: Open Trend Analysis

## components/dashboard/IndustryHero.tsx

L44: Health

L113: Health not measured

## components/dashboard/IndustryBoundary.tsx

L8: = Parameters

L16: Loading overview

L16: Retry overview

L33: 0 ?

L34: Loading forecast

L35: Forecast unavailable

L35: Retry forecast

L36: No forecast yet

## components/dashboard/RankedCategories.tsx

L26: No category data yet.

## pages/industries/ElectronicsDashboard.tsx

Data/service modules: @/api/industry, @/api/forecasts

L28: Consumer Electronics

L36: Component Risk & Demand Sensing

L43: Signal insight

L43: No verified signal narrative is available from this overview. Review the source before acting.

L43: Review trend evidence

L46: Active SKUs

L47: Logistics Disruptions

L48: Competitor Price Moves

L49: Avg Lead Time

L49: The industry overview does not report lead time yet.

L53: Demand Forecast

L53: P10/P50/P90 · Weekly resolution

L54: Top Product Categories

L54: Active SKU distribution

L59: Component Risk Radar

L59: Detailed source signals unavailable

L59: Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence.

L59: Open Trend Analysis

## pages/industries/FashionDashboard.tsx

Data/service modules: @/api/industry, @/api/forecasts

L35: Apparel & Fashion

L43: Trend & Assortment Intelligence

L50: Signal insight

L50: No verified signal narrative is available from this overview. Review the source before acting.

L50: Review trend evidence

L53: Active SKUs

L54: Validated Trend Signals

L55: Avg Sell-Through Rate

L55: The industry overview does not report sell-through yet.

L59: Aggregate Sell-Through Forecast

L59: Median forecast with an 80% model interval

L60: Top Trending Categories

L60: Share of active SKU demand

L65: Trend Velocity Signals

L65: Detailed source signals unavailable

L65: Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence.

L65: Open Trend Analysis

## pages/industries/HardwareDashboard.tsx

Data/service modules: @/api/industry, @/api/forecasts

L28: Hardware & Industrial Supply

L36: Lead-Time & Replenishment Intelligence

L43: Signal insight

L43: No verified signal narrative is available from this overview. Review the source before acting.

L43: Review trend evidence

L46: Active SKUs

L47: Price Signals

L48: Supply Alerts

L49: Fill Rate

L49: The industry overview does not report fill rate yet.

L53: Demand Forecast

L53: Expected demand with an 80% model interval

L54: Top Categories

L54: Share of active product count

L59: Active Supply-Chain Signals

L59: Detailed source signals unavailable

L59: Signal counts above come from the overview. Open Trend Analysis to inspect available source evidence.

L59: Open Trend Analysis

## pages/industries/PharmaDashboard.tsx

Data/service modules: @/api/industry, @/api/forecasts, @/api/pharma

L43: daysUntil(b.expiry_date)

L53: Released

L61: Quarantine

L69: Rejected / Recalled / Expired

L94: Pharmaceuticals

L107: GxP-Compliant Demand & Batch Intelligence

L129: Active SKUs

L129: Manufacturing active

L130: Batches Released

L130: QA-approved

L131: In Quarantine

L131: Pending QA review

L132: Expiring ≤ 90d

L133: Regulatory Signals

L133: FDA & EMA monitoring

L137: Demand forecast

L137: Demand estimate with a labeled model interval

L138: Expiry Timeline

L138: Batches within 90 days · Urgency-ranked

L140: Batch expiry unavailable

L140: Retry batches

L145: Batch Compliance Snapshot

L145: Current batch status distribution across the manufacturing pipeline

L147: Batch counts not reported

L150: No batch data yet

## components/dashboard/InsightCallout.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/dashboard/ExpiryTimeline.tsx

L43: 30 && days

## pages/Integrations.tsx

Data/service modules: @/api/integrations

L130: Live

L131: Beta

L132: Coming soon

L137: Connected

L138: Syncing

L139: Error

L140: Requested

L187: Sales history

L188: Inventory levels

L189: Product catalog

L190: Smart import (AI, multiple files)

L197: What are you importing?

L305: Push token

L309: Endpoint

L313: Example

L345: Products & SKUs

L346: Inventory

L347: Orders → sales

L419: Store

L420: Industry

L421: Last sync

L422: Result

L434: Disconnect Shopify?

L436: Disconnect

L447: Store domain

L447: my-store.myshopify.com

L449: Admin API access token

L452: shpat_••••

L455: Shopify admin → Settings → Apps → Develop apps → Admin API access token

L458: What to sync

L566: Integrations Hub

L567: Connect any data source  -  files, e-commerce, ERP, POS, warehouses or streams. Everything normalizes into SANKET

L571: 0 &&

L575: Loading integrations

L575: Retry catalogue

L579: Needs attention

L579: Failed syncs and connection requests that are waiting on you.

L588: Connected sources

L588: Working connections. Open one to sync, upload or disconnect.

L596: Filter integrations

L597: Search Tally, Shopify, inventory…

L597: Search integrations

L598: Filter integration category

L599: All categories

L602: Filter integrations by status

L603: All

L603: Available

L603: Attention

L616: No connectors match these filters

## components/integrations/ImportUploader.tsx

Data/service modules: @/api/integrations

L173: Import result

L181: CSV or Excel · up to 20 MB

L182: Analyzing file layout…

L183: V2 preview

L187: Tenant references and financial controls passed preview.

L190: Choose sheet and header rows manually

L192: Sheet

L193: First header row

L194: Last header row

L196: Analyze selected rows

L204: Saved workspace format applied. Review and press Import.

L205: AI suggestions unavailable. Manual mapping is available.

L207: Suggest mapping for this table

L208: 0 || selected.mapping.sku !== table.mapping.sku || selected.mapping.name !== table.mapping.name) &&

L209: New SKU review

L212: The SKU mapping changed. Review the selected source column; new codes are checked again on import.

L213: Create new SKUs from the selected mapping

L215: Date interpretation

L215: Use unambiguous source dates

L215: Day / month / year

L215: Month / day / year

L219: Skip / not supplied

L222: 0 &&

L222: Source preview

L226: Choose

L226: Include as detail

L226: Exclude

L231: Skip

L232: If this file is uploaded again

L233: Individual sales (identical rows are skipped)

L235: Currency of prices

L235: Workspace default

L235: INR

L235: USD

L237: Remember confirmed format in this workspace after a successful import

## components/ui/FileDropzone.tsx

L25: Drop a file or click to browse

L63: Remove file

## components/integrations/SmartImport.tsx

Data/service modules: @/api/integrations

L23: Product catalog

L24: Inventory levels

L25: Dated sales

L26: Period sales totals

L158: CSV or Excel · up to 20 MB each · each file is planned on its own

L162: Reading files and drafting a plan for each…

L164: 0 &&

L164: Import outcome

L213: Import into

L220: Reshape

L230: Period these totals cover

L231: From

L233: To

L237: Column mapping

L241: Skip / not supplied

L248: Recognised letter sizes are applied automatically. Original codes stay in the SKU. Numeric sizes and ranges are identified below; choose a letter size only if appropriate.

L251: Code, meaning or detected size

L254: Needs review only

L261: Original code

L263: Rows using it

L267: Detected size / override

L269: Leave blank

L275: Reset

L275: : !c.suggestion &&

L276: Keep blank

L280: No size codes match these filters.

L290: After (first rows)

L306: Update preview

L308: Import this file

## pages/Inventory.tsx

Data/service modules: @/api/inventory, @/api/export, @/api/skus, @/api/planningKeys

L62: Available

L63: Arriving

L64: Reserved

L73: Review shortage

L74: Review excess stock and incoming orders

L75: Review sales and stock data

L76: Keep monitoring

L78: How this is calculated

L166: void): Promise

L180: Product / SKU

L188: Store attention

L189: 0 &&

L199: Loading stock

L201: Stock overview

L201: Inventory

L202: See what you have, where it is, and which stores need attention.

L204: Refresh

L205: Export CSV

L206: Import stock

L207: Clear stock

L209: Stock could not be loaded

L209: Retry stock

L212: Build your stock picture

L213: Start with your catalogue, add sales history, then upload the quantities at each store. Your own data will appear here.

L215: 01 · Catalogue

L215: Add products and SKUs

L215: Give every variant a unique SKU code.

L216: 02 · Demand

L216: Add sales history

L216: Include store names to calculate local stock cover.

L217: 03 · Stock

L217: Upload on-hand, reserved and arriving quantities.

L220: Stock totals for current search and location

L221: Stock in scope

L222: Available units

L222: After reservations

L223: Arriving units

L223: Open inbound quantities

L225: Stock by SKU

L226: Stock filters

L228: Search stock

L228: Product, SKU or store

L229: Location

L229: All locations

L230: Attention

L231: All

L231: Needs stock

L231: Overstock

L231: Missing data

L233: Sort

L233: Sort inventory

L234: SKU

L234: Available: low to high

L234: Available: high to low

L234: Freshest update

L236: loc.demand_basis === "period_average")) &&

L236: Average-sales estimates are used where dated SKU history is unavailable. Store cover assumes the reported period average continues. Confirm stock dates and supplier lead times before acting; these estimates do not generate purchase or transfer decisions.

L241: Deselect all

L242: Delete Selected

L248: (expanded.has(row.sku_id) || location) ?

L252: Previous page

L252: Previous

L253: Next page

L253: Next

L258: Import warehouse stock

L258: Upload current quantities for each SKU and store

L263: Clear All Stock Positions

L266: Delete All Stock

L278: Delete Selected Stock Positions

## components/ui/ImportModal.tsx

L44: Promise

L59: void | Promise

L76: Importing rows...

L79: Import progress

L84: Please do not refresh this page

L220: Cancel

L227: Close

L246: How to add

L250: Bulk Import (CSV)

L261: Target Catalogue

L265: Quick Guidelines

L267: Required fields are marked with an asterisk (

L267: ).

L268: Set an

L268: External ID

L268: to match SKU codes and link logistics data.

L269: Choose a standard category. Clean taxonomies yield accurate forecast aggregations.

L274: Standard Categories

L286: Need a data template?

L287: Download our structured CSV spreadsheet to ensure formatting matches our parser rules.

L293: File Columns Mapping

L298: Required

L304: Optional

L328: Upload your inventory file

L329: CSV or Excel (.xlsx, .xls)

L345: Change file

L349: Ready

L350: Skipped

L351: Total

L356: Preview (First 5 Rows)

L361: First rows of the chosen file

L375: No valid rows found. Please fix columns or data and select another file.

L392: Created

L394: Failed

## pages/Legal.tsx

L22: Legal navigation

L24: Sanket home

L25: Back to home

L30: Legal

L46: legal@sanket.app

L50: Terms of Service

L50: Privacy Policy

L50: Home

## pages/LiveSales.tsx

Data/service modules: @/api/integrations

L33: Live Sales

L33: Real-time order activity from your connected Shopify store.

L36: Loading live sales

L36: Retry live sales

L38: No store connected

L40: Connect Shopify

L43: Revenue today

L43: In your store

L44: Units sold today

L45: Orders today

L46: Last sale

L46: No sale recorded yet today

L49: Units  -  last 24 hours

L49: Hourly order volume

L50: 0) ?

L50: No sales in the last 24 hours yet.

L52: Recent orders

L52: Most recent line items

L53: Waiting for the first sale…

L65: Updates arrive live over websocket when available, and are refreshed at least every 30s. Polling pulls new orders every 5 minutes; webhooks deliver instantly once SANKET is deployed on a public URL.

## pages/Login.tsx

L110: Planning flow

L111: From signal to accountable action

L135: Role-aware

L136: Audit-ready

L137: Tenant-isolated

L184: Skip to main content

L188: Sign in form

L190: Workspace access

L191: Welcome back

L192: Sign in to continue to your planning workspace.

L202: Sign in with Google

L210: Workspace

L214: acme-co

L221: Email

L226: you@company.com

L233: Password

L238: ••••••••

L254: Access is by invitation. Contact your SANKET administrator for an account.

## pages/NotFound.tsx

L8: 404 · Page unavailable

L9: Page not found

L10: The page you're looking for doesn't exist or has been moved.

L12: Go home

L13: Dashboard

## pages/Notifications.tsx

Data/service modules: @/api/notifications, @/api/buyingSheet

L75: WhatsApp

L76: The morning digest

L77: One message a day with what to order and what it is worth. No dashboard required.

L85: Loading digest settings

L85: Retry digest settings

L130: Recipients

L130: Owners and buyers who should get the digest.

L133: No numbers added yet.

L160: Phone

L161: 98765 43210

L169: Name (optional)

L170: Rajesh

L184: When and what

L184: Tuning that decides whether people keep reading.

L188: Send the daily digest

L202: Send at

L210: Minimum confidence

L230: Items per message

L246: Include open shortage alerts

L274: Preview

L275: Rendered from your live data  -  exactly what would be sent.

L296: Preview unavailable

L296: Retry preview

L298: Building the preview

L370: Buying sheet email

L370: Send procurement today

L371: Loading email settings

L371: Retry email settings

L375: Scheduled email is switched off on the server. Ask your operator to enable it after setup.

L380: Email recipients

L380: Up to 5 addresses, separated by commas.

L382: Email send hour

L383: Email timezone

L383: For example, Asia/Kolkata or Europe/London.

L385: One attempt each day, at or after this local hour. Failed sends are not retried automatically.

L388: Save email settings

L389: Send test email

L391: Send test email sends today's sheet only to your own account address.

## pages/onboarding/OnboardingPage.tsx

Data/service modules: @/api/onboarding

L41: Industry

L42: Primary vertical

L50: Data

L51: Catalog & history

L60: Planning calendar

L61: Periods & rules

L69: Team

L70: Invite colleagues

L79: Baseline forecast

L80: First plan

L220: Setup progress

## components/ui/Stepper.tsx

L32: Setup progress

## pages/onboarding/StepBaseline.tsx

Data/service modules: @/api/forecasts

Composed or dynamic component; inspect imported components and capture its runtime state.

## pages/onboarding/StepCalendar.tsx

Data/service modules: @/api/industry, @/api/onboarding

L117: Fiscal year starts

L122: Planning period

L123: Weekly

L124: Monthly

L126: Week starts on

L127: Monday

L128: Sunday

L130: Forecast horizon (weeks)

L130: How far ahead each plan looks

L139: Min. history (weeks)

L139: Minimum data before forecasting a SKU

L140: Service level

L140: Target fill rate (0.50-0.999)

L141: Review cadence

L143: Bi-weekly

## pages/onboarding/StepData.tsx

Data/service modules: @/api/integrations

L64: Product catalog

L65: SKUs, attributes, costs

L71: Sales history

L72: Historical units sold

L87: Integrations

## components/ai/OnboardingHelper.tsx

L7: Understand your uploaded data

L8: Summarize coverage and missing inputs, or ask how to connect a source. Connector answers use the current catalog.

L9: Connector question

L9: How do I connect Shopify?

## pages/onboarding/StepIndustry.tsx

Data/service modules: @/api/industry

L123: Loading your industry

## pages/onboarding/StepTeam.tsx

Data/service modules: @/api/onboarding

L17: Admin

L18: Analyst

L19: Viewer

L82: teammate@company.com

L83: Invitee email

L91: Role

L115: Seat limit reached

L120: Couldn

L120: Retry invites

L149: No invites yet

L150: Invite teammates now or do it later from Settings. You can keep going either way.

## pages/PharmaBatches.tsx

Data/service modules: @/api/pharma

L53: Pharma industry required

L65: Lot Number

L71: NDC

L74: Expiry

L88: Qty Remaining

L95: Cold Chain

L97: (b.cold_chain_required ?

L97: Required

L101: Action

L114: View only

L122: GxP Batches

L123: 21 CFR Part 11

L124: Pharma batch traceability  -  every action is written to the immutable audit log

L127: Expiry window

L136: Loading batches

L136: Retry batches

L144: Batches at expiry risk

L154: Confirm QA Release

L172: RELEASED

## pages/Products.tsx

Data/service modules: @/api/products, @/api/skus, @/api/export

L81: Active

L82: Seasonal

L83: Clearance

L84: Pre-Launch

L85: Discontinued

L278: Product

L283: Status

L284: SKUs

L285: Updated

L289: Product Catalogue

L290: All products in this industry. Each product groups one or more SKUs that carry pricing, lead time, and stock parameters for forecasting.

L292: Export CSV

L293: Import CSV

L294: New Product

L295: Delete All

L298: Loading product catalogue

L299: The product catalogue could not be loaded.

L299: Retry catalogue

L306: Total products

L306: In this catalogue

L307: Status set to active

L308: Categories

L309: Pre-launch

L309: Status set to pre-launch

L312: Catalogue filters

L315: Search products

L315: Search name, brand, category…

L317: Category

L317: All categories

L319: Catalogue view

L320: Grid

L321: List

L323: SKU counts are unavailable because the SKU list could not be loaded.

L329: Deselect All

L337: Your Product Catalogue is Empty

L337: Import a product catalog via CSV or click

L339: No products match your search

L339: Try adjusting your filter or search term.

L345: Products

L350: of

L352: Product pages

L353: Previous page

L355: Next page

L366: Import Products

L367: Upload a CSV or Excel file to bulk-add products from your warehouse catalog

L388: Single Product

L413: Product Image (optional)

L433: Choose Image

L434: PNG, JPG or WEBP

L452: Product Name

L452: e.g. My Product

L455: Brand

L455: e.g. Apex Tech

L456: External ID

L456: Your internal ID

L467: Select category…

L471: Subcategory

L471: Optional

L482: Delete All Products

L485: Delete Everything

L504: Delete Selected Products

## components/products/ProductCleanup.tsx

Data/service modules: @/api/ai

L26: Review product cleanup

L27: Select up to 40 SKUs. Suggestions never merge SKUs or change prices. Category edits apply to the parent product and its variants.

L29: Suggest cleanup

L30: Preparing suggestions…

L31: AI cleanup unavailable. You can edit products manually.

L33: AI-generated suggestions

L45: No supported attribute changes were suggested.

L46: Preview selected changes

L48: Apply reviewed changes

L51: The changes could not be applied. The record may have changed; generate a fresh preview.

L52: Reviewed changes saved.

## pages/Profile.tsx

L49: Your Profile

L49: Manage your personal details and account security.

L53: Edit profile

L83: Display name

L87: Your full name

L99: Account Details

L109: Managed by your identity provider.

L113: Role

L147: Password & Security

L166: More Settings

L169: Workspace settings

L170: Industry configuration

L171: Notification preferences

## pages/ResetPassword.tsx

L118: Reset password form

L142: New password

L147: Min. 8 characters

L175: Confirm new password

L180: Re-enter new password

## pages/ROIDashboard.tsx

Data/service modules: @/api/roi

L50: Return on investment

L51: Value from your decisions

L52: Estimates are labelled as estimates. Nothing here is money saved until supplier orders, receipts and sales confirm it.

L53: Ledger window

L58: Loading ROI ledger

L64: The ROI ledger could not be loaded

L64: Retry ledger

L79: Not measurable yet

L107: ) :

L117: Derived  -  not additional

L142: The ledger starts when there are recommendations to act on

L152: Review the decision queue

## components/ai/ManagementReport.tsx

Data/service modules: @/api/client

L50: Download ROI PDF

L51: Review report email

L53: The PDF could not be downloaded.

## pages/SalesAnalytics.tsx

Data/service modules: @/api/salesAnalytics, @/api/client

L40: Daily

L40: Weekly

L40: Monthly

L41: Last 30 days

L41: Last 90 days

L41: Last 12 months

L42: Today

L42: This week

L42: This month

L42: This year

L42: All time

L43: Connect a sales source

L65: (await apiClient.get

L101: point.bucket

L113: !series?.current_bucket || point.bucket

L129: Period starting

L130: Items sold

L131: Sales

L135: Product

L137: Sales amount

L137: 0 &&

L140: Delete all sales

L141: Sales date range

L142: Sales Analytics

L142: Turn your sales data into decisions. Explore performance, trends and key products.

L144: Delete all sales?

L144: Confirm delete all sales

L145: Sales performance overview

L147: Loading sales

L148: Client reports unavailable

L148: Retry reports

L151: Sales unavailable

L151: Retry sales

L167: Still being recorded; excluded from the trend comparison.

L185: Sales (before returns)

L188: Before returns

L193: Average order value

L200: Sales over time

L202: Sales chart type

L203: Chart grouping

L204: Chart measure

L205: Expand chart

L211: Amounts use different currencies. This chart compares items sold instead.

L214: See exact sales history

L215: Sales history, before returns

L222: Loading chart

L229: Location comparison unavailable

L229: Retry locations

L231: Top selling products

L231: Choose a period to see rankings

L232: Product sales period

L233: Loading products

L234: Product sales unavailable

L234: Retry products

L235: No sales recorded for this period

L236: Best-selling products

L240: Today · live feed

L242: Sales before returns

L244: Sales records

L249: Calendar totals & comparisons

L250: Comparisons use the same elapsed time in the previous calendar period. Sales amounts are before returns. Sales records may contain multiple items.

L261: Mixed currencies · shown separately

## components/charts/BranchSales.tsx

L49: value(row)

L62: Shares need non-negative values and a positive total. Bar view keeps these values visible.

L91: Chart labels

L127: 0 &&

L139: Sales amount

L139: Items sold

L140: COMPACT_ROWS &&

L140: View all

L161: Negative values are shown with a minus sign; bar length shows their size.

## components/sales/DateRangePill.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/sales/SalesTrendPlot.tsx

L63: So far (incomplete)

L64: Compared with average

## components/realtime/LiveIndicator.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/dashboard/ClientReports.tsx

L6: string): Column

L30: Sales Analytics · Imported reports

L31: Your sales, at a glance

L32: See how much you sold and where it came from.

L37: Sales after returns

L43: items sold, after returns

L44: From your uploaded sales report. Growth is unavailable without a comparable earlier period.

L50: Behind the sales

L51: Profit and purchases come from separate reports. Check each date range before comparing.

L54: Gross profit

L56: What remains after the cost of goods, before other business expenses.

L59: Stock purchased

L61: What you bought from suppliers, after purchase returns.

L65: 0 &&

L65: Profit by branch

L70: Products earning the most profit

L71: These are product codes (SKUs) ranked by reported gross profit, rather than items sold.

L75: Supplier purchases

L79: About these numbers

L80: Only figures present in your reports are shown. A sales-over-time chart needs dated sales records.

## pages/Settings.tsx

L35: Profile

L36: Workspace

L37: Industry

L38: Network

L39: Notifications

L159: Display Name

L160: Update display name

L181: Display name

L185: Your full name

L198: Account Details

L201: Email address

L208: Managed by your identity provider.

L211: User ID

L219: Tenant ID

L227: Role

L241: Password & Security

L269: Workspace Details

L278: Unique workspace identifier. Immutable.

L281: Account role

L289: Default industry

L299: Set by workspace configuration.

L304: Subscription

L332: Retry industry

L335: Workspace Industry

L336: Set when this workspace was created; every member shares it

L339: Code

L344: Forecast Horizon

L346: Audit Level

L353: Forecasting approaches in the catalogue

L371: Optimisation approaches in the catalogue

L405: Email Notifications

L405: Saved in this browser. Nothing here changes what the server sends.

L406: Email notification preferences

L409: Forecast ready

L410: Get notified when a new forecast run completes.

L416: Shortage alerts

L417: Immediate alert when a shortage risk is detected.

L423: Batch expiry warnings

L424: Reminder when batches are within 30 days of expiry.

L463: Settings

L463: Manage your profile, workspace, and notification preferences.

L466: Settings sections

## components/settings/FocusProfileCard.tsx

Data/service modules: @/api/industry

L108: = 1 && horizonNum

L123: Focus Profile

L124: Scope forecasts and trend signals to what your business actually sells. A rice mill might track “rice, paddy, basmati”; a farm-supply store “fertilizer, seed, pesticide”.

L127: Loading…

L138: Keywords

L139: e.g. rice, paddy, basmati  -  Enter to add

L145: Categories

L146: e.g. grain, milled  -  Enter to add

## components/settings/NetworkCard.tsx

Data/service modules: @/api/locations, @/api/planningKeys

L26: Name

L28: Kind

L31: Unconfirmed

L31: Warehouse

L31: Store

L36: Supplied by

L39: Choose warehouse

L45: Lead time (days)

L57: Active

L64: Network

L64: Confirm your warehouse, branches, and delivery lead times for advisory allocations and transfers.

L66: Loading locations

L66: Retry locations

L72: Allocation ready

L73: Transfers ready

L75: 0 &&

L78: Network locations

## components/ai/AISettings.tsx

Data/service modules: @/api/ai

L23: Loading AI settings…

L24: AI settings unavailable.

L36: AI assistance

L37: DeepSeek receives only the data categories you enable. AI suggestions require review before changing data or sending a message.

L39: Enable AI in this workspace

L40: Import data sharing

L41: Disabled  -  no AI requests

L41: Column headers only

L41: Headers and redacted type examples

L43: Share aggregate engine facts for summaries and questions

L44: Share screened product names for cleanup suggestions

L46: Save AI settings

L48: An owner or admin can change AI settings.

L49: AI settings could not be saved.

L50: AI settings saved.

L51: Manage saved import formats

## components/ai/ImportFormats.tsx

Data/service modules: @/api/ai

L16: Saved import formats

L17: Showing up to 1,000 formats. Disabling keeps the configuration; deleting requires review again on the next import.

L18: Loading formats…

L19: Saved formats could not be updated. Refresh and retry.

L20: No confirmed formats saved.

L24: Delete format

L26: Delete this saved format?

L26: Delete saved format

## components/ai/CommunicationPreferences.tsx

Data/service modules: @/api/communications

L13: Loading communication preferences…

L14: Communication preferences unavailable.

L26: Language and weekly email

L27: Your preferences follow your account. Weekly summaries use your account email and the current workspace’s approved engine facts.

L28: Summary language

L29: English

L29: हिन्दी

L29: తెలుగు

L29: தமிழ்

L31: Email me a weekly planning summary every Monday

L33: Timezone

L33: Asia/Kolkata

L34: Local delivery hour

L36: AI assistance, weekly summaries, and aggregate sharing must also be enabled by a workspace administrator.

L37: Email delivery unavailable  -  an operator must configure TLS SMTP.

L38: Scheduling unavailable  -  the durable queue must be connected.

L41: Save communication preferences

L42: Preferences could not be saved. Check the timezone and try again.

L43: Communication preferences saved.

## pages/ShortageAlerts.tsx

Data/service modules: @/api/shortageAlerts, @/api/decisions, @/api/export

L28: Critical

L29: Warning

L30: Info

L41: typeof lead === "number" && cover

L116: Stock risks

L117: Items likely to run short before the next supplier delivery, with a direct path to the recommended order.

L127: Critical risks

L127: Requires action now

L128: Warning signals

L128: Review this week

L129: Open alerts

L129: Awaiting your review

L133: Alert filters

L137: Resolution status

L138: All

L138: Open

L138: Acknowledged

L138: Resolved

L139: Severity

L145: Loading stock risks

L148: Stock risks could not be loaded

L148: Retry alerts

L158: No stock risks need action

L159: Stock cover is currently ahead of supplier lead times. You can still inspect inventory coverage or review all purchase decisions.

L162: View inventory

L163: Review decisions

L176: Alert thresholds

L177: The stock-cover rules currently used to surface risks.

L180: Rule scope

L181: Warn threshold

L182: Critical threshold

L183: Inventory weight

L184: P90 weight

L185: Trend weight

L186: Cooldown

L217: Review order

L255: Acknowledge

L256: Resolve

## pages/Skus.tsx

Data/service modules: @/api/skus, @/api/export

L87: Healthy

L88: Low Buffer

L89: At Risk

L134: margin

L138: lead time

L140: safety

L256: SKU

L258: Margin

L261: Health

L262: Updated

L267: SKU Catalogue

L268: All stock-keeping units for this industry. Each SKU carries cost, pricing, lead time, and safety stock values that flow directly into demand forecasts and replenishment logic.

L270: Export CSV

L271: Import CSV

L272: Delete All

L275: Loading SKU catalogue

L276: The SKU catalogue could not be loaded.

L276: Retry SKUs

L283: Total SKUs

L284: Active SKUs

L285: Long-lead SKUs

L285: Lead time over 45 days

L286: Average margin

L287: No SKU has both a price and a cost

L290: SKU filters

L292: Search SKUs

L292: Search code, name, external ID…

L293: SKU status

L293: All

L293: Active

L293: Inactive

L294: Sort

L294: Sort SKUs

L295: Recently updated

L295: SKU code

L295: Price, high to low

L296: Margin, high to low

L296: Lead time, short to long

L298: Catalogue view

L299: Grid

L300: List

L307: Deselect All

L315: Your SKU Catalogue is Empty

L315: Import SKUs via CSV to get started.

L317: No SKUs match your search

L317: Try adjusting your filter or search term.

L323: SKUs

L328: of

L335: Import SKUs

L336: Upload a CSV or Excel file to bulk-add SKUs and link them to existing products

L362: Delete All SKUs

L384: Delete Selected SKUs

## pages/TrendAnalysis.tsx

Data/service modules: @/api/trends

L40: Uploaded sales · units by date

L52: Company sales

L52: Actual units from your uploaded sales history.

L57: Manage data imports

L61: No sales recorded in this period

L62: No sales recorded in the prior period

L63: Change in sold units

L63: Against the preceding equal period.

L63: A non-zero prior period is needed.

L66: 0 &&

L68: Top SKUs by units sold

L69: Product / SKU

L70: Units

L71: Change

L79: External market interest

L79: Relative search interest matched to your catalogue. This index does not measure your sales or market growth.

L92: Refresh market interest

L135: All products

L136: All SKUs

L139: Understand demand for your products

L140: See what your company is selling and which market signals match your catalogue.

L141: Refresh

L143: Trend views

L144: Company trends

L145: Regional insights

L147: Trend filters

L148: Product

L149: SKU

L150: Period

L150: 28-day window

L150: 56-day window

L150: 84-day window

L152: State

L152: All states

L153: District

L153: All districts

L155: Catalogue options could not be loaded. Try Refresh.

L157: Loading company trends

L158: Company trends could not be loaded

L160: Start with your company catalogue

L160: Add your products and SKUs, then upload sales to see trends for your business.

L161: Add products and SKUs

## components/ui/SearchableSelect.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/charts/TrendScoreGauge.tsx

L10: Demand is strongly heating up

L11: Demand is ticking upward

L12: Demand looks stable

L13: Demand is softening slightly

L14: Demand is cooling down

L38: Signal score unavailable

L101: score

L133: Signal agreement

## pages/Webhooks.tsx

Data/service modules: @/api/webhooks

L63: Copy to clipboard

L135: Endpoint URL

L155: Subscribed Events

L173: Status

L177: Active

L179: Paused

L184: Failures

L198: Actions

L220: Event Trigger

L228: Delivery Status

L234: Attempts

L241: Response Code

L262: Delivered

L275: Retry

L299: Webhooks

L300: Manage developer endpoint routes, monitor live telemetry, and review delivery history.

L301: New Endpoint

L304: Active Integrations

L305: Loading endpoints

L305: Retry endpoints

L312: Webhook endpoints

L319: Real-time Deliveries

L319: Click a row to inspect its payload.

L320: Loading deliveries

L320: Retry deliveries

L327: Webhook deliveries

L347: Signing Secret Generated

L349: I've Saved It Safely

L354: only be shown once

L367: X-Sanket-Signature

L377: Delivery Inspector

L411: Attempt Count

L412: Response Status

L422: Delivery detail

L426: Request JSON Payload

L440: Response Header Body

L459: Delete webhook endpoint?

L466: Delete endpoint

L506: Add Webhook Endpoint

L532: Endpoint URL (HTTPS only)

L533: https://your-domain.com/webhooks/sanket

L538: Description

L539: Describe when and how this consumer route is triggered

L546: Subscribe to Event Triggers

## components/layout/AppShell.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/layout/Sidebar.tsx

Data/service modules: @/api/build, @/api/decisions

L94: Dashboard

L95: Buying sheet

L96: Decisions

L97: Forecasts

L98: Hybrid Forecasts

L102: Products

L103: SKUs

L104: Inventory

L105: Shortage Alerts

L109: Trend Analysis

L110: Sales Analytics

L111: ROI Dashboard

L115: Data Quality

L116: Integrations

L117: WhatsApp Digest

L210: Plan

L211: Stock

L212: Measure

L213: Data

L247: asideRef.current?.querySelector

L312: Main navigation

L348: Close navigation

L369: Compliance

L371: GxP Batches

L381: Settings

L394: Collapse

## components/layout/TopBar.tsx

Data/service modules: @/api/shortageAlerts, @/api/decisions

L120: Dashboard

L124: Stock

L124: Products

L125: Detail

L127: SKUs

L130: Inventory

L132: Measure

L132: Market Trends

L134: Plan

L137: Decisions

L139: Shortage Alerts

L141: Sales Analytics

L143: Analytics

L143: Financial Impact

L145: ROI

L147: Data

L147: Data Quality

L149: WhatsApp Digest

L151: Compliance

L151: GxP Batches

L153: Live Sales

L155: Integrations

L157: Developer

L157: Webhooks

L159: Profile

L161: Billing

L163: Settings

L238: Open profile menu

L244: 0 &&

L272: Dark mode

L282: Notifications

L283: Open notifications

L303: Checking alerts…

L344: Alerts unavailable

L345: We could not check every source. Open alerts to review and retry.

L350: All Systems Healthy

L372: Security Role

L373: Organization ID

L374: Workspace Sector

L390: Subscription Plan

L391: Platform Settings

L413: Sign out

## components/layout/WorkspaceIndustryBadge.tsx

Data/service modules: @/api/industry

L8: Fashion & Apparel

L9: Consumer Electronics

L10: Pharmaceuticals

L11: Agrocenter

L12: Tools & Hardware

## components/auth/SubscriptionGate.tsx

Data/service modules: @/api/billing

L299: Payment received, activation pending.

L312: Your 14-day free trial has expired.

L316: Access Blocked:

L329: Toggle yearly billing

L364: Trial

L366: 14-Day Free Trial

L371: Free

L372: then ₹4,995/mo

L375: 10,000 SKUs

L376: 5 User Seats

L394: Growth

L439: Scale

L463: 100,000 SKUs

L464: 25 User Seats

L481: Enterprise

L483: Enterprise Custom

L488: Custom

L489: pricing

L492: Unlimited SKUs

L493: GxP Compliance

L534: Billing Email

L536: you@company.com

L576: Full Name

L578: John Doe

L585: Company Name

L587: Acme Corp

L594: Expected SKUs

L601: Select expected SKUs...

L602: 100,000 - 500,000 SKUs

L603: 500,000 - 1,000,000 SKUs

L604: Over 1,000,000 SKUs

L609: Message / Requirements

L611: Tell us about your inventory and forecasting needs...

## components/onboarding/SetupBanner.tsx

Data/service modules: @/api/onboarding

L41: Finish setting up your workspace

L57: Dismiss

## components/layout/ScrollManager.tsx

Composed or dynamic component; inspect imported components and capture its runtime state.

## components/ai/DataChat.tsx

Data/service modules: @/api/aiInteractive, @/api/communications

L52: AI-generated

L54: AI Assistant

L56: Data answers

L58: Ask about sales, stock or forecasts. Answers are read-only and cite their source.

L60: Reading your workspace sources…

L61: AI answer unavailable. Try again or open the source pages.

L63: Ask Sanket AI about your data

L63: Ask me anything…

L64: Cancel question

L65: 0 && !pending &&

L65: Clear

L66: Send question

L70: Sanket AI

L72: Read-only answers from sales, inventory, catalogue, trends and saved forecasts. Questions stay in this session. Each answer includes its source.

L75: Question about your data

L76: Ask question

L78: Clear conversation

## components/dashboard/ConfidenceGauge.tsx

L9: Data readiness

L15: Data readiness score

L22: View reasons

## components/dashboard/SalesKpiRow.tsx

Data/service modules: @/api/salesAnalytics

L18: !series?.current_bucket || point.bucket

L38: Sales metrics

L39: Sales (before returns)

L43: Items sold

L43: Before returns

## components/dashboard/WeekdayActivity.tsx

L14: Busiest day

L16: Loading busiest day

L17: Busiest day unavailable

L17: Retry busiest day

L18: No daily sales in this range

L23: Items sold per day · average

L37: Recorded days only; today is left out until it finishes.

## components/dashboard/WhatsAppStatus.tsx

Data/service modules: @/api/notifications

L14: Checking…

L23: WhatsApp delivery

# Appendix B. API and model reference

Endpoint paths are router-relative. Combine with the router prefix and application mount prefix. Permissions, parameters and validation remain authoritative in the named source. Supporting APIs can exist without a standalone screen. Field declarations do not imply every field is editable or visible.

## ai

Source: backend/app/routers/ai.py

Prefix: /ai

POST /data-quality/fix

POST /product-cleanup

POST /product-cleanup/confirm

POST /summary/{feature}

## ai_interactive

Source: backend/app/routers/ai_interactive.py

Prefix: /ai

POST /scenarios/interpret

POST /data-qa

## anomaly

Source: backend/app/routers/anomaly.py

Prefix: /anomaly

GET /skus

## auth

Source: backend/app/routers/auth.py

Prefix: /auth

GET /config

POST /session

POST /dev-login

POST /sandbox-session

POST /logout

POST /signup

POST /google-signup

POST /accept-invite

## billing

Source: backend/app/routers/billing.py

Prefix: /billing

GET /config

GET /plans

GET /subscription

POST /subscription

POST /subscription/verify

POST /create-order

POST /verify-payment

POST /subscription/cancel

POST /portal

GET /usage

POST /razorpay/webhook

## buying_sheet

Source: backend/app/routers/buying_sheet.py

Prefix: /buying-sheet

GET 

POST /locks

POST /locks/{lock_id}/release

PUT /settings

GET /send

PUT /send

POST /send/test

## communications

Source: backend/app/routers/communications.py

Prefix: /communications

POST /weekly/recover

## data_quality

Source: backend/app/routers/data_quality.py

Prefix: /data-quality

GET /report

POST /fix

## decisions

Source: backend/app/routers/decisions.py

Prefix: /decisions

GET 

POST /refresh

POST /{decision_id}/accept

POST /{decision_id}/dismiss

GET /policy

PUT /policy

## demo_request

Source: backend/app/routers/demo_request.py

Prefix: /demo-requests

POST 

## export

Source: backend/app/routers/export.py

Prefix: /export

GET /buying-sheet.xlsx

GET /buying-sheet.csv

GET /roi.pdf

GET /forecast.xlsx

GET /forecast-board.xlsx

GET /signals.csv

GET /products.csv

GET /skus.csv

GET /inventory.csv

GET /alerts.csv

## financial

Source: backend/app/routers/financial.py

Prefix: /financial

GET /impact

## forecast_accuracy

Source: backend/app/routers/forecast_accuracy.py

Prefix: /forecast

GET /accuracy

## forecast_board

Source: backend/app/routers/forecast_board.py

Prefix: /forecasts/board

GET 

GET /cards

GET /skus/{sku_id}/why

## forecasts

Source: backend/app/routers/forecasts.py

Prefix: /forecasts

GET /average-sales

GET /latest

POST /refresh

POST /generate

POST /backtest

GET /ml-health

GET /confidence

## hybrid_forecast

Source: backend/app/routers/hybrid_forecast.py

Prefix: /forecast

POST /hybrid/runs

GET /hybrid/runs/{run_id}

POST /hybrid

## industry_router

Source: backend/app/routers/industry_router.py

Prefix: See router construction and mount

GET /industry/context

GET /industry/workspace

GET /industry/catalog

GET /industry/profile

PUT /industry/profile

POST /industry/activate

## integrations

Source: backend/app/routers/integrations.py

Prefix: /integrations

GET /shopify

POST /shopify/connect

POST /shopify/sync

DELETE /shopify

GET /shopify/live

POST /shopify/webhook

## integrations_hub

Source: backend/app/routers/integrations_hub.py

Prefix: /integrations

GET /catalog

POST /{provider}/connect

DELETE /{provider}

POST /{provider}/sync

POST /upload/analyze

POST /import/plan

POST /import/plan/preview

POST /import/plan/confirm

POST /upload

POST /ingest

POST /v2/preview

POST /v2/confirm

## inventory

Source: backend/app/routers/inventory.py

Prefix: /inventory

GET /overview

PUT /levels

POST /levels/bulk-delete

DELETE /levels/all

GET /coverage

GET /levels

GET /eoq

GET /cost-analysis

## invites

Source: backend/app/routers/invites.py

Prefix: /invites

GET 

POST 

DELETE /{invite_id}

## locations

Source: backend/app/routers/locations.py

Prefix: /locations

GET 

GET /forecast

PATCH /{location_id}

## management_reports

Source: backend/app/routers/management_reports.py

Prefix: /management

POST /roi/preview

POST /roi/email

POST /supplier/{decision_id}/preview

POST /supplier/{decision_id}/email

## notifications

Source: backend/app/routers/notifications.py

Prefix: /notifications

GET /whatsapp

PUT /whatsapp

GET /whatsapp/preview

POST /whatsapp/test

## onboarding

Source: backend/app/routers/onboarding.py

Prefix: /onboarding

GET /state

PUT /state

GET /readiness

## planning

Source: backend/app/routers/planning.py

Prefix: /planning

GET /config

PUT /config

## products

Source: backend/app/routers/products.py

Prefix: /products

POST /bulk-delete

DELETE /all

GET 

POST 

GET /{product_id}

DELETE /{product_id}

PATCH /{product_id}

## roi

Source: backend/app/routers/roi.py

Prefix: /roi

GET /summary

## sales_analytics

Source: backend/app/routers/sales_analytics.py

Prefix: /analytics/sales

DELETE /all

GET /client-reports

GET /summary

GET /timeseries

GET /branches

GET /top-products

POST /ingest

## scenarios

Source: backend/app/routers/scenarios.py

Prefix: /scenarios

GET /presets

POST /simulate

## shortage_alerts

Source: backend/app/routers/shortage_alerts.py

Prefix: /alerts

GET 

PATCH /{alert_id}/acknowledge

PATCH /{alert_id}/resolve

GET /rules

POST /rules

PUT /rules/{rule_id}

## signals

Source: backend/app/routers/signals.py

Prefix: /signals

GET 

POST 

POST /{signal_id}/validate

## skus

Source: backend/app/routers/skus.py

Prefix: /skus

GET 

POST /{product_id}/skus

POST /bulk

POST /bulk-delete

DELETE /all

DELETE /{sku_id}

GET /{sku_id}

PATCH /{sku_id}

## trends

Source: backend/app/routers/trends.py

Prefix: /trends

GET /company/catalogue

GET /company

POST /company/refresh

GET /live

GET /score

GET /economic

GET /social

GET /supply-chain

GET /regional

POST /refresh

## webhooks

Source: backend/app/routers/webhooks.py

Prefix: /webhooks

GET /endpoints

POST /endpoints

PATCH /endpoints/{endpoint_id}

DELETE /endpoints/{endpoint_id}

GET /deliveries

POST /deliveries/{delivery_id}/retry

## websocket

Source: backend/app/routers/websocket.py

Prefix: See router construction and mount

WEBSOCKET /ws

## Model: alert

Source: backend/app/models/alert.py

L17: class AlertRule(UUIDPrimaryKey, TimestampMixin, Base):

L23: tenant_id: Mapped[uuid.UUID] = mapped_column(

L26: industry: Mapped[IndustryCode] = mapped_column(

L29: rule_name: Mapped[str] = mapped_column(Text, nullable=False)

L30: enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L31: warn_coverage_days: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)

L32: critical_coverage_days: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)

L33: trend_weight: Mapped[Decimal] = mapped_column(

L36: p90_weight: Mapped[Decimal] = mapped_column(

L39: inventory_weight: Mapped[Decimal] = mapped_column(

L42: cooldown_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=60)

L43: notify_webhook: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L44: notify_websocket: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L47: class ShortageAlert(UUIDPrimaryKey, Base):

L50: tenant_id: Mapped[uuid.UUID] = mapped_column(

L53: industry: Mapped[IndustryCode] = mapped_column(

L56: sku_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

L57: rule_id: Mapped[uuid.UUID | None] = mapped_column(

L60: severity: Mapped[AlertSeverity] = mapped_column(

L63: status: Mapped[AlertStatus] = mapped_column(

L66: risk_score: Mapped[Decimal] = mapped_column(Numeric(6, 4), nullable=False)

L67: coverage_days: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))

L68: p10_demand: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))

L69: p50_demand: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))

L70: p90_demand: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))

L71: trend_score: Mapped[Decimal | None] = mapped_column(Numeric(6, 4))

L72: drivers: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

L73: title: Mapped[str] = mapped_column(Text, nullable=False)

L74: message: Mapped[str] = mapped_column(Text, nullable=False)

L75: fired_at: Mapped[datetime] = mapped_column(

L78: acknowledged_by: Mapped[uuid.UUID | None] = mapped_column(

L81: acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L82: resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L83: resolution_note: Mapped[str | None] = mapped_column(Text)

## Model: audit

Source: backend/app/models/audit.py

L15: class AuditLog(Base):

L18: id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

L19: tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L20: user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

L21: industry: Mapped[IndustryCode | None] = mapped_column(

L24: action: Mapped[str] = mapped_column(Text, nullable=False)

L25: entity_type: Mapped[str] = mapped_column(Text, nullable=False)

L26: entity_id: Mapped[str | None] = mapped_column(Text)

L27: old_value: Mapped[dict | None] = mapped_column(JSONB)

L28: new_value: Mapped[dict | None] = mapped_column(JSONB)

L29: ip_address: Mapped[str | None] = mapped_column(INET)

L30: user_agent: Mapped[str | None] = mapped_column(Text)

L31: request_id: Mapped[str | None] = mapped_column(Text)

L32: occurred_at: Mapped[datetime] = mapped_column(

## Model: base

Source: backend/app/models/base.py

L11: class TimestampMixin:

L12: created_at: Mapped[datetime] = mapped_column(

L15: updated_at: Mapped[datetime] = mapped_column(

L23: class UUIDPrimaryKey:

L24: id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

## Model: billing

Source: backend/app/models/billing.py

L17: class SubscriptionStatus(enum.StrEnum):

L26: class MeterKind(enum.StrEnum):

L37: class Plan(Base):

L40: id: Mapped[str] = mapped_column(Text, primary_key=True)

L41: display_name: Mapped[str] = mapped_column(Text, nullable=False)

L42: tier: Mapped[str] = mapped_column(Text, nullable=False)

L43: base_price_cents: Mapped[int] = mapped_column(Integer, nullable=False)

L44: billing_interval: Mapped[str] = mapped_column(Text, nullable=False, default="month")

L45: razorpay_plan_id: Mapped[str | None] = mapped_column(Text)

L47: trial_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L48: included_quotas: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L49: overage_rates_cents: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L50: is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L51: created_at: Mapped[datetime] = mapped_column(

L58: class Subscription(UUIDPrimaryKey, TimestampMixin, Base):

L61: tenant_id: Mapped[uuid.UUID] = mapped_column(

L64: plan_id: Mapped[str] = mapped_column(Text, ForeignKey("plans.id"), nullable=False)

L65: status: Mapped[SubscriptionStatus] = mapped_column(

L70: razorpay_customer_id: Mapped[str | None] = mapped_column(Text)

L71: razorpay_subscription_id: Mapped[str | None] = mapped_column(Text, unique=True)

L72: current_period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

L73: current_period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

L74: cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

L75: cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L76: subscription_metadata: Mapped[dict] = mapped_column(

L81: class UsageEvent(Base):

L84: id: Mapped[int] = mapped_column(

L88: tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L89: meter: Mapped[MeterKind] = mapped_column(SAEnum(MeterKind, name="meter_kind"), nullable=False)

L90: quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L91: occurred_at: Mapped[datetime] = mapped_column(

L96: idempotency_key: Mapped[str | None] = mapped_column(Text)

L97: event_metadata: Mapped[dict] = mapped_column("metadata", JSONB, nullable=False, default=dict)

## Model: demo_request

Source: backend/app/models/demo_request.py

L10: class DemoRequest(Base, UUIDPrimaryKey, TimestampMixin):

L13: name: Mapped[str] = mapped_column(String, nullable=False)

L14: email: Mapped[str] = mapped_column(String, nullable=False)

L15: company: Mapped[str] = mapped_column(String, nullable=False)

L16: industry: Mapped[str] = mapped_column(String, nullable=False)

L17: tier: Mapped[str] = mapped_column(String, nullable=False)

L18: message: Mapped[str] = mapped_column(String, nullable=True)

## Model: enums

Source: backend/app/models/enums.py

L6: class LocationKind(enum.StrEnum):

L12: class IndustryCode(enum.StrEnum):

L20: class TenantTier(enum.StrEnum):

L26: class TenantStatus(enum.StrEnum):

L33: class UserRole(enum.StrEnum):

L41: class ProductStatus(enum.StrEnum):

L49: class SignalType(enum.StrEnum):

L60: class SignalStatus(enum.StrEnum):

L67: class GxPBatchStatus(enum.StrEnum):

L75: class ForecastRunStatus(enum.StrEnum):

L82: class TrendSignalSource(enum.StrEnum):

L99: class TrendSignalKind(enum.StrEnum):

L107: class AlertSeverity(enum.StrEnum):

L113: class AlertStatus(enum.StrEnum):

L120: class DecisionKind(enum.StrEnum):

L128: class DecisionStatus(enum.StrEnum):

L135: class DecisionUrgency(enum.StrEnum):

L142: class DataQualitySeverity(enum.StrEnum):

## Model: forecast

Source: backend/app/models/forecast.py

L17: class ForecastRun(UUIDPrimaryKey, TimestampMixin, Base):

L20: tenant_id: Mapped[uuid.UUID] = mapped_column(

L23: industry: Mapped[IndustryCode] = mapped_column(

L26: run_name: Mapped[str | None] = mapped_column(Text)

L27: model_stack: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)

L28: horizon_weeks: Mapped[int] = mapped_column(SmallInteger, nullable=False)

L29: granularity: Mapped[str] = mapped_column(Text, nullable=False, default="weekly")

L30: filters: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L31: status: Mapped[ForecastRunStatus] = mapped_column(

L41: triggered_by: Mapped[uuid.UUID | None] = mapped_column(

L44: started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L45: completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L46: error_message: Mapped[str | None] = mapped_column(Text)

L47: metrics: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L48: artifact_path: Mapped[str | None] = mapped_column(Text)

L51: class ForecastResult(Base):

L56: id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), default=uuid.uuid4)

L57: tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L58: run_id: Mapped[uuid.UUID] = mapped_column(

L61: sku_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L62: forecast_date: Mapped[date] = mapped_column(Date, nullable=False)

L63: p10: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L64: p50: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L65: p90: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L66: model_name: Mapped[str] = mapped_column(Text, nullable=False)

L67: created_at: Mapped[datetime] = mapped_column(

## Model: industry

Source: backend/app/models/industry.py

L19: class Industry(TimestampMixin, Base):

L22: code: Mapped[IndustryCode] = mapped_column(

L25: display_name: Mapped[str] = mapped_column(Text, nullable=False)

L26: default_horizon_weeks: Mapped[int] = mapped_column(SmallInteger, nullable=False)

L27: granularity_dimensions: Mapped[list[str]] = mapped_column(

L30: required_signal_types: Mapped[list[str]] = mapped_column(

L33: sku_attribute_schema: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L34: forecast_models: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)

L35: optimization_models: Mapped[list[str]] = mapped_column(

L38: audit_level: Mapped[str] = mapped_column(Text, nullable=False, default="standard")

L41: class IndustryProfile(UUIDPrimaryKey, TimestampMixin, Base):

L44: tenant_id: Mapped[uuid.UUID] = mapped_column(

L49: industry: Mapped[IndustryCode] = mapped_column(

L52: custom_horizon_weeks: Mapped[int | None] = mapped_column(SmallInteger)

L53: custom_signal_types: Mapped[list[str]] = mapped_column(

L56: model_overrides: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L57: feature_flags: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L59: tenant: Mapped[Tenant] = relationship(

## Model: integration

Source: backend/app/models/integration.py

L16: class IntegrationConnection(UUIDPrimaryKey, TimestampMixin, Base):

L30: tenant_id: Mapped[uuid.UUID] = mapped_column(

L35: provider: Mapped[str] = mapped_column(Text, nullable=False)

L37: status: Mapped[str] = mapped_column(Text, nullable=False, default="disconnected")

L38: shop_domain: Mapped[str | None] = mapped_column(Text)

L39: access_token_encrypted: Mapped[str | None] = mapped_column(Text)

L41: target_industry: Mapped[IndustryCode] = mapped_column(

L44: last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L45: last_sync_status: Mapped[str | None] = mapped_column(Text)

L46: last_sync_stats: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L47: error_message: Mapped[str | None] = mapped_column(Text)

L48: state: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

## Model: inventory

Source: backend/app/models/inventory.py

L17: class InventoryLevel(UUIDPrimaryKey, TimestampMixin, Base):

L35: tenant_id: Mapped[uuid.UUID] = mapped_column(

L38: sku_id: Mapped[uuid.UUID] = mapped_column(

L41: industry: Mapped[IndustryCode] = mapped_column(

L44: location: Mapped[str] = mapped_column(Text, nullable=False, default="default")

L45: on_hand_units: Mapped[Decimal] = mapped_column(

L48: inbound_units: Mapped[Decimal] = mapped_column(

L51: reserved_units: Mapped[Decimal] = mapped_column(

L54: as_of: Mapped[datetime] = mapped_column(

L57: source: Mapped[str] = mapped_column(Text, nullable=False, default="manual")

L58: attributes: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

## Model: invite

Source: backend/app/models/invite.py

L17: class InviteStatus(enum.StrEnum):

L24: class Invite(UUIDPrimaryKey, TimestampMixin, Base):

L31: tenant_id: Mapped[uuid.UUID] = mapped_column(

L34: email: Mapped[str] = mapped_column(CITEXT, nullable=False)

L35: role: Mapped[UserRole] = mapped_column(

L38: status: Mapped[InviteStatus] = mapped_column(

L47: token_hash: Mapped[str] = mapped_column(Text, unique=True, nullable=False)

L48: invited_by: Mapped[uuid.UUID | None] = mapped_column(

L51: expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

## Model: location

Source: backend/app/models/location.py

L29: class Location(UUIDPrimaryKey, TimestampMixin, Base):

L36: tenant_id: Mapped[uuid.UUID] = mapped_column(

L39: code: Mapped[str] = mapped_column(Text, nullable=False)

L40: name: Mapped[str] = mapped_column(Text, nullable=False)

L41: kind: Mapped[LocationKind] = mapped_column(

L46: parent_location_id: Mapped[uuid.UUID | None] = mapped_column(

L49: lead_time_days_from_parent: Mapped[int | None] = mapped_column(SmallInteger)

L50: is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L51: attributes: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L54: class LocationForecastResult(Base):

L59: id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), default=uuid.uuid4)

L60: tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L61: run_id: Mapped[uuid.UUID] = mapped_column(

L64: sku_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L65: location_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L66: forecast_date: Mapped[date] = mapped_column(Date, nullable=False)

L67: p10: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L68: p50: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L69: p90: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

L70: share: Mapped[Decimal] = mapped_column(Numeric(9, 6), nullable=False)

L71: share_basis: Mapped[str] = mapped_column(Text, nullable=False)

L72: method: Mapped[str] = mapped_column(Text, nullable=False, default="share_split_v1")

L73: created_at: Mapped[datetime] = mapped_column(

## Model: pharma

Source: backend/app/models/pharma.py

L17: class PharmaBatch(UUIDPrimaryKey, TimestampMixin, Base):

L20: tenant_id: Mapped[uuid.UUID] = mapped_column(

L23: sku_id: Mapped[uuid.UUID] = mapped_column(

L26: lot_number: Mapped[str] = mapped_column(Text, nullable=False)

L27: ndc_code: Mapped[str | None] = mapped_column(Text)

L28: manufactured_at: Mapped[date] = mapped_column(Date, nullable=False)

L29: expiry_date: Mapped[date] = mapped_column(Date, nullable=False)

L30: quantity_produced: Mapped[int] = mapped_column(Integer, nullable=False)

L31: quantity_remaining: Mapped[int] = mapped_column(Integer, nullable=False)

L32: gxp_status: Mapped[GxPBatchStatus] = mapped_column(

L37: cold_chain_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

L38: storage_temp_min_c: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))

L39: storage_temp_max_c: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))

L40: qa_released_by: Mapped[uuid.UUID | None] = mapped_column(

L43: qa_released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L44: recall_reason: Mapped[str | None] = mapped_column(Text)

L45: recalled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L46: certificate_url: Mapped[str | None] = mapped_column(Text)

L47: metadata_: Mapped[dict] = mapped_column("metadata", JSONB, nullable=False, default=dict)

L49: sku: Mapped[Sku] = relationship("Sku", back_populates="pharma_batches", lazy="raise")  # type: ignore[name-defined]

## Model: product

Source: backend/app/models/product.py

L16: class Product(UUIDPrimaryKey, TimestampMixin, Base):

L19: tenant_id: Mapped[uuid.UUID] = mapped_column(

L22: industry: Mapped[IndustryCode] = mapped_column(

L25: external_id: Mapped[str | None] = mapped_column(Text)

L26: name: Mapped[str] = mapped_column(Text, nullable=False)

L27: brand: Mapped[str | None] = mapped_column(Text)

L28: category: Mapped[str] = mapped_column(Text, nullable=False)

L29: subcategory: Mapped[str | None] = mapped_column(Text)

L30: status: Mapped[ProductStatus] = mapped_column(

L35: attributes: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L37: skus: Mapped[list[Sku]] = relationship(

L42: class Sku(UUIDPrimaryKey, TimestampMixin, Base):

L45: tenant_id: Mapped[uuid.UUID] = mapped_column(

L48: product_id: Mapped[uuid.UUID] = mapped_column(

L51: industry: Mapped[IndustryCode] = mapped_column(

L54: sku_code: Mapped[str] = mapped_column(Text, nullable=False)

L55: external_id: Mapped[str | None] = mapped_column(Text)

L56: gtin: Mapped[str | None] = mapped_column(Text)

L57: description: Mapped[str | None] = mapped_column(Text)

L58: unit_cost: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))

L59: unit_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))

L60: currency: Mapped[str] = mapped_column(String(3), nullable=False, default="USD")

L61: lead_time_days: Mapped[int | None] = mapped_column(SmallInteger)

L62: moq: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

L63: safety_stock: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L64: reorder_point: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L65: attributes: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L66: is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L68: product: Mapped[Product] = relationship("Product", back_populates="skus", lazy="raise")

L69: pharma_batches: Mapped[list[PharmaBatch]] = relationship(  # type: ignore[name-defined]

## Model: production_lock

Source: backend/app/models/production_lock.py

L16: class ProductionLock(UUIDPrimaryKey, TimestampMixin, Base):

L25: tenant_id: Mapped[uuid.UUID] = mapped_column(

L28: industry: Mapped[IndustryCode] = mapped_column(

L31: product_id: Mapped[uuid.UUID] = mapped_column(

L34: colour: Mapped[str] = mapped_column(Text, nullable=False)

L35: quantities: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L36: skipped_sizes: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

L37: horizon_days: Mapped[int] = mapped_column(Integer, nullable=False)

L38: expected_on: Mapped[date] = mapped_column(Date, nullable=False)

L39: locked_by: Mapped[uuid.UUID] = mapped_column(

L42: locked_at: Mapped[datetime] = mapped_column(

L45: released_by: Mapped[uuid.UUID | None] = mapped_column(

L48: released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L49: release_reason: Mapped[str | None] = mapped_column(Text)

## Model: recommendation

Source: backend/app/models/recommendation.py

L36: class Recommendation(UUIDPrimaryKey, TimestampMixin, Base):

L44: tenant_id: Mapped[uuid.UUID] = mapped_column(

L47: industry: Mapped[IndustryCode] = mapped_column(

L50: sku_id: Mapped[uuid.UUID] = mapped_column(

L53: run_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

L54: location_id: Mapped[uuid.UUID | None] = mapped_column(

L57: source_location_id: Mapped[uuid.UUID | None] = mapped_column(

L61: kind: Mapped[DecisionKind] = mapped_column(

L65: status: Mapped[DecisionStatus] = mapped_column(

L70: urgency: Mapped[DecisionUrgency] = mapped_column(

L76: headline: Mapped[str] = mapped_column(Text, nullable=False)

L77: recommended_units: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L80: baseline_units: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L82: accepted_units: Mapped[int | None] = mapped_column(Integer)

L84: confidence: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)

L85: confidence_band: Mapped[str] = mapped_column(Text, nullable=False, default="insufficient")

L87: unit_cost: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))

L88: unit_price: Mapped[Decimal] = mapped_column(

L91: currency: Mapped[str] = mapped_column(Text, nullable=False, default="INR")

L93: reasons: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

L94: economics: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L95: inputs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L99: linked_alert_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

L101: decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L102: decided_by: Mapped[uuid.UUID | None] = mapped_column(

L105: dismissal_reason: Mapped[str | None] = mapped_column(Text)

L106: expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

## Model: sales

Source: backend/app/models/sales.py

L16: class HistoricalSale(Base):

L22: id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), default=uuid.uuid4)

L23: tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L24: sku_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L25: industry: Mapped[IndustryCode] = mapped_column(

L28: sale_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

L29: channel: Mapped[str] = mapped_column(Text, nullable=False, default="unknown")

L30: region: Mapped[str | None] = mapped_column(Text)

L31: units_sold: Mapped[int] = mapped_column(Integer, nullable=False)

L32: gross_revenue: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))

L33: net_revenue: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))

L34: returns: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L35: promo_flag: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

L36: markdown_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))

L39: in_stock: Mapped[bool | None] = mapped_column(Boolean)

L42: record_key: Mapped[str | None] = mapped_column(Text)

L44: location: Mapped[str | None] = mapped_column(Text)

L45: metadata_: Mapped[dict] = mapped_column("metadata", JSONB, nullable=False, default=dict)

## Model: signal

Source: backend/app/models/signal.py

L25: class ExternalSignal(UUIDPrimaryKey, TimestampMixin, Base):

L28: tenant_id: Mapped[uuid.UUID] = mapped_column(

L31: industry: Mapped[IndustryCode] = mapped_column(

L34: signal_type: Mapped[SignalType] = mapped_column(

L37: status: Mapped[SignalStatus] = mapped_column(

L40: source_name: Mapped[str] = mapped_column(Text, nullable=False)

L41: source_url: Mapped[str | None] = mapped_column(Text)

L42: effective_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

L43: expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L44: region: Mapped[str | None] = mapped_column(Text)

L45: category_tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)

L46: sku_tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)

L47: raw_payload: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L48: processed_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 6))

L49: sentiment_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 4))

L50: impact_weight: Mapped[Decimal | None] = mapped_column(Numeric(5, 4))

L51: validated_by: Mapped[uuid.UUID | None] = mapped_column(

L54: validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L57: class SignalCluster(UUIDPrimaryKey, TimestampMixin, Base):

L60: tenant_id: Mapped[uuid.UUID] = mapped_column(

L63: industry: Mapped[IndustryCode] = mapped_column(

L66: cluster_label: Mapped[str] = mapped_column(Text, nullable=False)

L67: signal_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L68: centroid_embedding: Mapped[object] = mapped_column(

L72: representative_ids: Mapped[list[uuid.UUID]] = mapped_column(

L75: cohesion_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 4))

## Model: tenant

Source: backend/app/models/tenant.py

L28: class Tenant(UUIDPrimaryKey, TimestampMixin, Base):

L31: slug: Mapped[str] = mapped_column(CITEXT, unique=True, nullable=False)

L32: display_name: Mapped[str] = mapped_column(Text, nullable=False)

L33: tier: Mapped[TenantTier] = mapped_column(

L36: status: Mapped[TenantStatus] = mapped_column(

L46: industry: Mapped[IndustryCode] = mapped_column(

L49: max_skus: Mapped[int] = mapped_column(Integer, nullable=False, default=10000)

L50: max_users: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=5)

L51: data_retention_days: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=730)

L52: settings: Mapped[dict] = mapped_column(

L57: trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L58: contract_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L60: users: Mapped[list[User]] = relationship(

L63: industry_profiles: Mapped[list[IndustryProfile]] = relationship(  # type: ignore[name-defined]

L68: class User(UUIDPrimaryKey, TimestampMixin, Base):

L71: tenant_id: Mapped[uuid.UUID] = mapped_column(

L74: email: Mapped[str] = mapped_column(CITEXT, nullable=False)

L78: firebase_uid: Mapped[str | None] = mapped_column(Text, unique=True)

L81: password_hash: Mapped[str | None] = mapped_column(Text)

L82: full_name: Mapped[str] = mapped_column(Text, nullable=False)

L83: role: Mapped[UserRole] = mapped_column(

L89: is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L90: last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L91: mfa_secret: Mapped[str | None] = mapped_column(Text)

L92: mfa_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

L94: tenant: Mapped[Tenant] = relationship("Tenant", back_populates="users", lazy="raise")

L95: refresh_tokens: Mapped[list[RefreshToken]] = relationship(

L100: class RefreshToken(Base):

L103: id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

L104: user_id: Mapped[uuid.UUID] = mapped_column(

L107: tenant_id: Mapped[uuid.UUID] = mapped_column(

L110: token_hash: Mapped[str] = mapped_column(Text, unique=True, nullable=False)

L111: expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

L112: revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L113: ip_address: Mapped[str | None] = mapped_column(INET)

L114: user_agent: Mapped[str | None] = mapped_column(Text)

L115: created_at: Mapped[datetime] = mapped_column(

L121: user: Mapped[User] = relationship("User", back_populates="refresh_tokens", lazy="raise")

## Model: trend

Source: backend/app/models/trend.py

L17: class TrendSignal(UUIDPrimaryKey, Base):

L26: tenant_id: Mapped[uuid.UUID | None] = mapped_column(

L29: industry: Mapped[IndustryCode] = mapped_column(

L32: source: Mapped[TrendSignalSource] = mapped_column(

L35: kind: Mapped[TrendSignalKind] = mapped_column(

L38: series_key: Mapped[str] = mapped_column(Text, nullable=False)

L39: category_tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)

L40: sku_tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)

L41: region: Mapped[str | None] = mapped_column(Text)

L42: raw_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 6))

L43: normalized_score: Mapped[Decimal] = mapped_column(Numeric(6, 4), nullable=False)

L44: confidence: Mapped[Decimal] = mapped_column(

L47: captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

L48: ingested_at: Mapped[datetime] = mapped_column(

L51: payload: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L54: class HybridForecastRun(UUIDPrimaryKey, Base):

L62: tenant_id: Mapped[uuid.UUID] = mapped_column(

L65: industry: Mapped[IndustryCode] = mapped_column(

L68: base_run_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

L69: horizon_weeks: Mapped[int] = mapped_column(nullable=False)

L71: status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")

L72: request_params: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L74: trend_score: Mapped[Decimal | None] = mapped_column(Numeric(6, 4), nullable=True)

L75: signal_volatility: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)

L76: alpha: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)

L77: beta: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)

L78: scenarios: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

L79: drivers: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

L81: result: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

L82: error: Mapped[str | None] = mapped_column(Text, nullable=True)

L83: completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

L84: created_at: Mapped[datetime] = mapped_column(

## Model: webhook

Source: backend/app/models/webhook.py

L16: class WebhookEventType(enum.StrEnum):

L28: class WebhookEndpoint(UUIDPrimaryKey, TimestampMixin, Base):

L31: tenant_id: Mapped[uuid.UUID] = mapped_column(

L34: url: Mapped[str] = mapped_column(Text, nullable=False)

L35: secret: Mapped[str] = mapped_column(Text, nullable=False)

L36: enabled_events: Mapped[list[str]] = mapped_column(

L47: is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

L48: description: Mapped[str | None] = mapped_column(Text)

L49: last_delivery_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L50: failure_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L53: class WebhookDelivery(Base):

L56: id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

L57: tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)

L58: endpoint_id: Mapped[uuid.UUID] = mapped_column(

L61: event_type: Mapped[WebhookEventType] = mapped_column(

L69: event_id: Mapped[uuid.UUID] = mapped_column(

L72: payload: Mapped[dict] = mapped_column(JSONB, nullable=False)

L73: attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

L74: status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")

L75: response_status: Mapped[int | None] = mapped_column(Integer)

L76: response_body: Mapped[str | None] = mapped_column(Text)

L77: next_retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L78: delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

L79: created_at: Mapped[datetime] = mapped_column(

# Appendix C. Capture checklist and source baseline

S-01 PLACEHOLDER | frontend/src/pages/AcceptInvite.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-02 PLACEHOLDER | frontend/src/pages/Billing.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-03 PLACEHOLDER | frontend/src/pages/BuyingSheet.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-04 PLACEHOLDER | frontend/src/pages/Dashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-05 PLACEHOLDER | frontend/src/pages/DataQuality.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-06 PLACEHOLDER | frontend/src/pages/Decisions.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-07 PLACEHOLDER | frontend/src/pages/detail/ProductDetail.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-08 PLACEHOLDER | frontend/src/pages/detail/SkuDetail.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-09 PLACEHOLDER | frontend/src/pages/FinancialImpact.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-10 PLACEHOLDER | frontend/src/pages/Forecasts.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-11 PLACEHOLDER | frontend/src/pages/ForgotPassword.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-12 PLACEHOLDER | frontend/src/pages/HybridForecasts.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-13 PLACEHOLDER | frontend/src/pages/industries/AgrocenterdDashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-14 PLACEHOLDER | frontend/src/pages/industries/ElectronicsDashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-15 PLACEHOLDER | frontend/src/pages/industries/FashionDashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-16 PLACEHOLDER | frontend/src/pages/industries/HardwareDashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-17 PLACEHOLDER | frontend/src/pages/industries/PharmaDashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-18 PLACEHOLDER | frontend/src/pages/Integrations.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-19 PLACEHOLDER | frontend/src/pages/Inventory.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-20 PLACEHOLDER | frontend/src/pages/Legal.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-21 PLACEHOLDER | frontend/src/pages/LiveSales.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-22 PLACEHOLDER | frontend/src/pages/Login.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-23 PLACEHOLDER | frontend/src/pages/NotFound.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-24 PLACEHOLDER | frontend/src/pages/Notifications.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-25 PLACEHOLDER | frontend/src/pages/onboarding/OnboardingPage.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-26 PLACEHOLDER | frontend/src/pages/onboarding/StepBaseline.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-27 PLACEHOLDER | frontend/src/pages/onboarding/StepCalendar.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-28 PLACEHOLDER | frontend/src/pages/onboarding/StepData.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-29 PLACEHOLDER | frontend/src/pages/onboarding/StepIndustry.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-30 PLACEHOLDER | frontend/src/pages/onboarding/StepTeam.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-31 PLACEHOLDER | frontend/src/pages/PharmaBatches.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-32 PLACEHOLDER | frontend/src/pages/Products.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-33 PLACEHOLDER | frontend/src/pages/Profile.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-34 PLACEHOLDER | frontend/src/pages/ResetPassword.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-35 PLACEHOLDER | frontend/src/pages/ROIDashboard.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-36 PLACEHOLDER | frontend/src/pages/SalesAnalytics.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-37 PLACEHOLDER | frontend/src/pages/Settings.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-38 PLACEHOLDER | frontend/src/pages/ShortageAlerts.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-39 PLACEHOLDER | frontend/src/pages/Skus.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-40 PLACEHOLDER | frontend/src/pages/TrendAnalysis.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

S-41 PLACEHOLDER | frontend/src/pages/Webhooks.tsx | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.

Baseline: repository 1c618c1, local file snapshot of 2 November 2026. Local changes may differ from committed or deployed code. The companion editable Markdown carries the same narrative and control inventory. A companion source manifest hashes the frontend register. No application source was changed for documentation.

Verification boundary: this is source-grounded documentation plus historical visual references. Current authenticated screenshots, tenant data, dynamic/server-generated copy and delivery receipts remain capture placeholders. Retained industry dashboards are catalogued but not advertised as separately routed current Dashboard screens.
