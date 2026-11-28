# Fashion catalog: styles, costs and editing (sub-project A)

**Date:** 2026-11-28
**Status:** design approved in chat 2026-11-28; this document awaits review
**Branch:** `feat/fashion-client-journey` (worktree `.claude/worktrees/fashion-journey`,
cut from `upgrade/2026-11-18-models` at `7f0b10a`)

## Where this comes from

A live walkthrough as a first-time Apparel & Fashion client (Atelier Kora: 25 SKUs,
`XS`–`XL`/`FREE` sizes, INR pricing, 2,559 sales rows, 75 stock positions) produced a
stumble report. It splits into six sub-projects, done in order, each with its own
spec → plan → TDD build:

| | Sub-project |
|---|---|
| **A** | **Catalog: styles, costs and editing** (this document) |
| B | First-run access and trial |
| C | One set of planning settings |
| D | Industry scope, Team tab, Billing page |
| E | Fashion scenario levers on Hybrid forecasting |
| F | UI polish |

A is the fashion blocker. Without real styles the Buying Sheet refuses to run, every
product label reads "Imported items, Olive M", and without cost and lead time the
Decisions, ROI and Financial Impact pages show dashes or zero.

## Root causes (confirmed in code)

1. **Every imported SKU is put under one catch-all product.** `import_rows`
   (`backend/app/services/integrations/file_import.py`, products branch) calls
   `_ensure_import_product` and inserts every SKU with that product's id.
   `map_product_row` reads `name` and `category` and the upsert never writes them
   anywhere. The style name is lost.
2. **The Buying Sheet refuses catch-all catalogs by design.** `build_sheet`
   (`services/buying_sheet.py`) returns `no_styles` when one product with category
   `Imported` holds more than 80% of SKUs. Its message sends people to Integrations,
   which has no screen to fix it.
3. **Cost is read as selling price.** The `price` alias set includes `costprice`,
   `unitcost` and `cost`. A catalog with a cost column can have its cost stored as the
   selling price, and a sales file with only a cost column gets revenue computed from
   cost.
4. **Buying fields are never imported.** `unit_cost`, `lead_time_days`, `moq`,
   `safety_stock` and `reorder_point` exist on `skus` but no import field feeds them.
5. **Nothing can be fixed in the app.** `ProductDetail` and `SkuDetail` are read-only
   apart from the active toggle and image. `SkuUpdate` has no way to move a SKU to
   another product, so even the API cannot put a SKU into a style.

## Goal

A fashion client uploads a catalog and gets real styles, each with its colour and size
variants, carrying cost and lead time. Anything that did not group can be grouped in
the app in one sitting. Every page then names products the way the client does.

## Design

### 1. The importer groups rows into styles

One change in the products branch of `import_rows`. The onboarding uploader, the
Integrations uploader and Smart Import all go through it, so all three get it.

**New `style` field.** Header aliases (after `_norm`): `style`, `stylecode`, `styleno`,
`stylenumber`, `stylename`, `styleid`, `parentsku`, `parentcode`, `parent`, `parentid`,
`article`, `articleno`, `articlenumber`, `modelno`, `modelnumber`. `productcode` is
deliberately **not** an alias: in many exports it is the SKU itself.

**Style rule for each row**, as a pure function (`style_identity(row)`) so it is unit
tested on its own:

1. If the row has a style value, the style **key** is that value, case-folded with
   whitespace collapsed. The display name is the row's product name with its own
   variant stripped (below). If there is no name, the style value itself.
2. Otherwise, if the row has a product name, the key and display name are the name
   with the row's own variant stripped.
3. Otherwise (SKU code only) the row has no style and its SKU goes to the catch-all
   product, as today. There is nothing honest to group it by.

**Stripping the variant from a name.** Remove trailing segments that equal one of
*that row's own* colour, size, or original size label (case-insensitive). Segments
are separated by whitespace, `-`, `–`, `/`, `|`, `,`, or wrapped in parentheses.
Only trailing segments are removed, only the row's own values, and never down to an
empty string (then the name is kept whole). Examples:

| Name | Colour | Size | Style name |
|---|---|---|---|
| `Kora Draped Linen Blazer - Olive - M` | Olive | M | `Kora Draped Linen Blazer` |
| `Kora Tee Black (L)` | Black | L | `Kora Tee` |
| `Black Tee` | Black | M | `Black Tee` (the colour is not trailing) |
| `Free Flow Kaftan FREE` | Ivory | FREE | `Free Flow Kaftan` |

**Finding or creating the style's product.** In order:

1. a product whose `external_id` is `style:<key>`;
2. otherwise a product in the workspace with the same name (case-insensitive), that is
   not the catch-all. If its `external_id` is empty it is set to `style:<key>`, so
   later imports find it by step 1. An existing different `external_id` is left alone;
3. otherwise a new product, with that name, `external_id = style:<key>`, the most common
   non-empty category among the style's rows (first seen wins a tie; `Uncategorized`
   if none), the most common brand, status `active`, and
   `attributes = {"source": "file_upload", "style_code": <raw style value or null>}`.

When rows of one style disagree on category or name, the importer uses the rule above
and adds one warning per style to the import result ("Style Kora Tee: rows list 2
categories; used Tops").

**Where an existing SKU goes.** On conflict (the SKU code already exists) the SKU moves
into its style **only if it currently sits in the catch-all product**. A SKU someone
already placed in a style is never moved by an upload. In SQL:
`product_id = CASE WHEN skus.product_id = :catch_all THEN excluded.product_id ELSE skus.product_id END`.

**Idempotent.** Re-uploading the same file finds the same styles by key and changes
nothing it does not have to.

**Results.** `products_created` (already in the result type) now counts new styles. The
result also says how many SKUs were placed in styles and how many stayed ungrouped.

**Preview before saving.** For `kind="products"` the analyze response gains a
`style_preview`: number of styles, number of variants, the first 20 styles with their
variant counts, and the count of rows that will stay ungrouped. The uploader shows it
as "25 variants in 5 styles" above the import button.

**Every industry.** A style is a product family. The rule is industry-neutral; only
the label changes. Fashion screens say "Style", the others say "Product group".

### 2. Cost and buying fields

New import fields for `kind="products"`, each with validation and a row error naming
the SKU when a value cannot be read:

| Field | Aliases (after `_norm`) | Rule |
|---|---|---|
| `unit_cost` | `unitcost`, `costprice`, `cost`, `landedcost`, `purchaseprice`, `buyprice`, `buyingprice`, `costperunit` | decimal, ≥ 0 |
| `lead_time_days` | `leadtime`, `leadtimedays`, `leaddays`, `leadtimeindays`, `supplierleadtime` | whole number, 0–730 |
| `moq` | `moq`, `minorderqty`, `minorderquantity`, `minimumorderqty`, `minimumorderquantity`, `minqty` | whole number, ≥ 1 |
| `safety_stock` | `safetystock`, `bufferstock`, `safetystockunits` | whole number, ≥ 0 |
| `reorder_point` | `reorderpoint`, `reorderlevel`, `rop` | whole number, ≥ 0 |

"Whole number" accepts `12` and `12.0`, rejects `12.5`. A blank cell means "not in this
file" and keeps the stored value (same COALESCE rule as price and description today).

**The cost fix.** `costprice`, `unitcost` and `cost` are removed from the `price`
aliases. `amount` and `rate` stay price. For sales files a cost column is no longer
used as selling price; it is kept in `source_columns` like any other unmapped column.
A mapping a tenant saved earlier still applies exactly as they chose it.

The new fields are added to `import_layout._FIELDS["products"]` and
`import_plan.DESTINATION_FIELDS["products"]`, and `style` joins the products
destination too, so Smart Import's derived style reaches the importer. The frontend's
legacy field list gets the same additions.

### 3. Sorting out what is already in "Imported items"

Workspaces that imported before this fix keep their catch-all product. Two ways out:

- **Re-upload the catalog.** Section 1 moves each catch-all SKU into its style.
- **Organize in the app**, for files the client no longer has or SKUs the rule cannot
  place.

**Products page banner.** When the catch-all holds any SKU:
"25 items aren't in a style yet. The Buying Sheet needs styles to plan buys.
[Organize into styles]". A secondary line: "Or re-upload your catalog file. We'll
group it for you."

**Organize screen** (route `/workspace/products/organize`):

- **Suggested styles**, built server-side with the same rule from what is stored for
  each catch-all SKU: `attributes.style`, then `description`, with the SKU's own
  colour/size stripped. Each suggestion shows an editable style name, a category field
  (pre-filled with the most common category seen, else empty and required), and its
  SKUs as rows (code, colour, size) with checkboxes, all ticked.
- **Not grouped**: SKUs no rule could place, each with an "Add to style…" picker
  (existing styles or one of the suggested ones) and a "New style" option.
- One **Create N styles** button applies everything in one transaction, then returns to
  Products with a toast: "5 styles created, 25 items organized."
- Empty state when nothing is left: "Every item is in a style."

**Backend.**

- `GET /api/v1/products/organize/suggestions` returns
  `{ungrouped_count, groups: [{key, name, category, brand, skus: [{id, sku_code, color, size, description}]}], leftovers: [...]}`.
  Read-only, gated by subscription like the rest of `/products`.
- `POST /api/v1/products/organize` takes
  `{groups: [{product_id?: uuid, name?: str, category?: str, brand?: str, sku_ids: [uuid]}]}`.
  A group with `product_id` moves its SKUs into that product; without one it needs a
  `name` (422 otherwise) and finds or creates a product by that name, using the same
  steps as the importer. A new product with no `category` gets `Uncategorized`; the
  screen asks for one, so that only happens through the API. Up to 500 groups and
  5,000 SKUs a call.
  - All-or-nothing. Any SKU id or product id not found **in the caller's workspace**
    fails the whole call with 404 and changes nothing (RLS session plus an explicit
    `tenant_id` filter, as every products query does).
  - A SKU listed twice, or a group pointing at the catch-all, gives 422.
  - Viewers are refused by the existing write guard in `TenantContextMiddleware`.
  - Audited as `catalog.organized`, with per-group product id and SKU count.
- The same `POST` is what the SKU page's **Change style** uses, with one group of one
  SKU. A SKU in any product can move this way, not only catch-all SKUs.

**The catch-all once empty.** The products list hides the catch-all product when it
has no SKUs, so a cleaned-up catalog does not show an empty "Imported items" row.

**Buying Sheet.** The `no_styles` reason becomes "Your items aren't grouped into
styles yet." and the page's link becomes **Organize items**, pointing to
`/workspace/products/organize`.

### 4. Editing in the app

Viewers see none of the edit controls below. The server already refuses their writes;
hiding the controls just stops offering what will fail.

**Product page** (`pages/detail/ProductDetail.tsx`):

- **Edit**: name (required), category (required), subcategory, brand, status. Saves
  through the existing `PATCH /products/{id}`.
- **Add variant**: SKU code (required), colour, size, selling price, unit cost, lead
  time. Saves through the existing `POST /products/{id}/skus`. Sizes are checked by the
  industry rules the server already applies, and its message is shown on the size field.
- The catch-all product shows no Edit button. In its place: "This holds items that
  aren't in a style yet. [Organize into styles]".

**SKU page** (`pages/detail/SkuDetail.tsx`):

- **Buying details** card with an Edit mode for unit cost, selling price, lead time,
  MOQ, safety stock, reorder point, colour, size and description. Each field has one
  plain line under it:
  - Unit cost: what you pay for one piece.
  - Selling price: what a customer pays for one piece.
  - Lead time: days from placing an order to stock arriving.
  - MOQ: the smallest order your supplier accepts.
  - Safety stock: pieces kept aside so you don't run out while waiting for stock.
  - Reorder point: when stock falls to this, it's time to order.
- Saves through `PATCH /skus/{id}`. Colour and size are **merged** into the SKU's
  attributes; the edit must never drop `source`, `source_columns`, `size_label` or
  other stored keys.
- **Style**: shows the parent style as a link, with **Change…** opening a style picker
  that calls `POST /products/organize`.

**New Product modal** (Products page): every required field shows the asterisk its
help text promises ("Required fields are marked with an asterisk (*)").

### 5. Names everywhere

No fallback or display trick. Forecasts, Hybrid forecasts, Sales Analytics and the
Dashboard's Best Sellers already show `product.name` plus the variant. Once SKUs sit
under real styles they read "Kora Draped Linen Blazer, Olive M". One backend test pins
this through a real service; live QA checks all four pages.

### 6. What lights up without code changes

Data Quality, Decisions (capital committed, working capital vs. old policy), ROI and
Financial Impact already compute from `unit_cost` and `lead_time_days`. They fill in
once those fields are imported or entered, and keep saying "not measurable yet"
wherever the data is still missing. Live QA confirms each one.

## Error handling

- Row-level problems (bad cost, bad lead time, unknown size) skip that row with a
  message naming the row and SKU, as the importer does today. Up to 50 messages are
  returned.
- Organize is all-or-nothing. On any error the client keeps the screen as the user left
  it and shows the server's message.
- Nothing invents a style. A SKU with no style, name or description stays ungrouped and
  is shown as such.

## Security and tenancy

- No schema migration; every column used already exists.
- All reads and writes run in the caller's RLS session (`db.session(str(tenant_id))`)
  with explicit `tenant_id` filters. No superuser path.
- Tests prove a SKU id or product id from another workspace gives 404 on organize and
  changes nothing in either workspace.
- Audit: imports already write `import.*` events; organize writes `catalog.organized`;
  product and SKU edits already write audit records.

## Testing

**Backend (pytest, real Postgres via testcontainers):**

- `style_identity` and variant stripping: the table above plus edge cases (no name,
  name equal to its colour, parenthetical variants, size label vs. canonical size).
- Import with a style column: 25 rows → 5 products, SKUs attached, categories set.
- Import by name only: the same file without the style column gives the same 5 styles.
- SKU-code-only rows stay in the catch-all.
- Re-import of the same file creates nothing new.
- A SKU already in a real style is not moved by a later import.
- An existing product with the same name is reused, not duplicated.
- Category disagreement produces one warning per style.
- Cost fields parsed and stored; blank keeps the old value; `12.5` lead time is a row
  error; `cost` header maps to `unit_cost` and no longer to price (products and sales).
- Analyze returns `style_preview` with the right counts.
- Organize: suggestions for catch-all SKUs; apply creates styles and moves SKUs;
  foreign SKU or product id → 404 with nothing changed; duplicate SKU → 422; catch-all
  as target → 422.
- Buying Sheet leaves `no_styles` after organizing.
- One read path (sales analytics top products) returns the style's name.

**Frontend (Vitest):**

- Uploader shows the new fields and the style preview.
- Products banner appears only when the catch-all holds SKUs.
- Organize screen: renders suggestions, unticks a SKU, renames a style, submits the
  right body, handles an error.
- Product edit and Add variant submit the right bodies.
- SKU Buying details submits merged attributes; Change style calls organize.
- Viewer role: no edit controls on either page.
- New Product modal marks required fields.

**Live (in-app browser, local stack from this worktree):** upload an Atelier Kora-style
catalog (25 SKUs, 5 styles, cost and lead time columns) with its sales and stock files.
Then check: Products shows 5 styles; Buying Sheet is ready; Forecasts, Hybrid, Sales
Analytics and Best Sellers show style names; Data Quality, Decisions, ROI and Financial
Impact show money figures. Also organize a workspace that still has a catch-all
catalog through the new screen.

## Out of scope

- The cramped uploader layout and other polish (sub-project F).
- Buying Sheet calculations themselves.
- V2-contract imports, which already require a product code per SKU.
- Deleting empty products automatically.
