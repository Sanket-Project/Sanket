# SANKET
## From Dashboards to WhatsApp Digest
Product reference and screen-by-screen operating manual

English | 2 November 2026 | Repository baseline 1c618c1 | Frontend package 0.1.0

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

Pending live evidence: deployed product version, authenticated tenant values/roles, current screenshots, provider delivery/read receipts, worker enablement, approved scheduled Meta templates and inbound STOP handling. These remain explicit gaps; no runtime-verbatim completeness claim is made without the live assets. The following appendices preserve static labels and declarations to support completion.
