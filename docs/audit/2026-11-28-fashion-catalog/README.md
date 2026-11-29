# Live QA — fashion catalog: styles, costs and editing (sub-project A)

**Date:** 2026-11-29
**Build:** `feat/fashion-client-journey` at `ca2da08` (`/health` reported `git_sha: ca2da08`)
**Spec / plan:** `docs/superpowers/specs/2026-11-28-fashion-catalog-styles-design.md`,
`docs/superpowers/plans/2026-11-28-fashion-catalog-styles.md`

## Set-up

- **Isolated database.** The local dev database is at migration 0047 (admin-console
  work); this branch stops at 0043. QA ran against a separate local database,
  `sanket_fashion_qa`, migrated to 0043. The worktree's gitignored env copies point
  every database URL at it, and Redis at index 3. `pg_stat_activity` confirmed the
  stack connected to `sanket_fashion_qa` only.
- **Stack.** `scripts/start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180`
  from the worktree. The ML service used the main checkout's `backend/ml/.venv`
  through a directory junction (ML code is identical on both branches).
- **Workspaces.** Two clearly synthetic fashion workspaces, `atelier-kora-qa` and
  `atelier-kora-legacy-qa`, each with an owner login and an active subscription row
  marked `qa_fixture`. The trial flow is sub-project B, so the subscription was set
  directly.
- **Files.** `fixtures/` holds the synthetic QA files: **Synthetic QA fixture — not
  client data.** 25 SKUs in 5 styles (`XS`–`XL`/`FREE`, INR, cost, lead time, MOQ),
  the same catalogue without a style column, a legacy SKU + description file,
  1,303 sales rows across 18 weeks and three channels, and 75 stock rows at one
  warehouse and two stores.
- **Browser.** gstack `/browse` is not installed, so the in-app Browser pane was used.
  It cannot open an OS file dialog; CSVs were served from a temporary, untracked
  `frontend/public/__qa__/` folder (deleted afterwards) and attached to the real
  uploader's file input, so analysis, preview and import ran as a user would see them.

## What was checked

| # | Check | Result |
|---|---|---|
| 1 | Upload preview for the catalogue | "25 variants in 5 styles", style ← Style Code, name ← Product Name auto-mapped (`01-upload-style-preview.jpg`) |
| 2 | Catalogue import | "Imported 25 of 25 rows · 25 items placed in styles (5 new)" |
| 3 | Sales and stock import | 1,303 new sales rows; 75 of 75 stock rows |
| 4 | Products page | 5 styles × 5 SKUs, 5 categories, brand Atelier Kora, no "Imported items", no banner (`02-products-five-styles.jpg`) |
| 5 | Style page | Edit and Add variant present; margin 62.9 %, lead time 21 days from imported cost and lead time |
| 6 | Add variant | Ivory S added; style shows 6 SKUs (`03-add-variant.jpg`) |
| 7 | SKU page | Parent style linked, Change… offered; cost ₹1,850, price ₹4,990, lead time 21, MOQ 6 |
| 8 | Edit buying details | Safety stock saved as 4; stored attributes (style, brand, source) kept |
| 9 | Forecasts / Hybrid / Sales Analytics / Best Sellers | Every surface names styles ("Kora Draped Linen Blazer, Olive L"); "Imported items" appears 0 times |
| 10 | Buying Sheet | **Ready**: 1,811 units to make across 12 colours in 5 articles; estimated cost ₹23.1 L at unit cost (`05-buying-sheet-ready.jpg`) |
| 11 | Data Quality | The "25 SKUs missing lead time and unit cost" issue is gone; remaining issues are honest (the QA-added variant has no stock; one sales spike) |
| 12 | Decisions | Capital committed ₹31.3 L; working capital vs. old policy ₹3.7 L (both "—" before) |
| 13 | Financial Impact | Annual holding cost ₹1.7 L per-SKU from unit cost (₹0 before) |
| 14 | ROI | Cost of open recommended orders ₹31.3 L; approved savings ₹0 because nothing was approved |
| 15 | Legacy catalogue (SKU + description only) | Preview and result say nothing could be grouped; 25 items stay in Imported items; Forecasts show "Imported items" (the original complaint, reproduced) |
| 16 | Legacy Buying Sheet | "Your items aren't grouped into styles yet." with **Organize items** → `/workspace/products/organize` (`06-legacy-buying-sheet-organize-link.jpg`) |
| 17 | Products banner | "25 items aren't in a style yet…" with Organize into styles (`08-products-banner.jpg`) |
| 18 | Organize | 5 groups suggested from stored descriptions, 0 leftovers; Create disabled until each has a category; after Create, 5 styles and no Imported items (`07-organize-suggestions.jpg`) |
| 19 | Legacy Buying Sheet after Organize | **Ready**: 1,811 units, 5 articles; cost says "Add unit costs to see the cost" because that file had none (`09-legacy-buying-sheet-ready.jpg`) |

## Defects found and fixed during QA

- The buying-details form showed the API's `1850.0000`; it now shows `1850`
  (`04-…before-fix.jpg`, `10-…after-fix.jpg`). Fixed test-first in `ca2da08`.
- A catalogue with nothing to group previewed as "25 variants in 0 styles"; it now
  says none of the rows has a style or a product name. Fixed test-first in `ca2da08`.
- The Organize panels used a hand-rolled solid box; the design rule test caught it.
  Fixed in `e653d42`.

## Seen, but belonging to later sub-projects

- **C:** sales import with price and quantity still reports "Revenue by date: Missing
  fields: revenue".
- **C:** Dashboard says "20 decisions" while Decisions lists 25 orders.
- **C:** after a catalogue-only import, an automatic forecast refresh fails (no sales
  yet) and its "Refresh failed" banner stays next to a later good forecast until a
  manual retry.

## Incidents during QA

- The first stack start recreated the `prisma-postgres-1` container from the worktree's
  compose file. The named volume `prisma_postgres_data` was reused; all databases and
  the main dev database's 6 workspaces were confirmed intact.
- After a session pause the preview launcher started the **main checkout's** stack
  (`git_sha af50adc`) against the main dev database for about a minute. It ran its normal
  start-up only (seed found existing workspaces; no imports or edits) and was stopped
  before any QA action. The worktree stack was then started directly and confirmed by
  `git_sha` and `pg_stat_activity`.
