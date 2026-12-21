# Manual-test fixes: navigation, Release Admin, Settings, Sanket AI, imports, product grouping

Date: 1 December 2026. Branch: `feat/platform-admin-console-v2` (working tree, uncommitted).
Source: the user's manual-testing report of the same date, issues 1–7.

Each section states the root cause found in the code or the running app, then the change.

## 1. Sidebar groups do not collapse

**Root cause.** `NavParent` in `frontend/src/components/layout/Sidebar.tsx` computes
`expanded = childActive || open` and its click handler is `if (!childActive) onToggle()`.
While you are on Products or SKUs, Catalog is forced open and clicks are ignored. Leaving
for Stock levels clears `childActive`, which is why the group only folds after a detour.
Every group (Catalog, Inventory, Analytics, Data & connections) shares this component.

**Change.** The open set becomes the only source of `aria-expanded`. Clicking a parent always
toggles it. When the route enters a group (first load, refresh, or navigation), that group is
added to the open set once, so you always land with your page visible but can fold it. A folded
group that holds the current page keeps accent styling on its parent row, so the active
location stays visible. The open set stays in `localStorage` as today. The collapsed rail's
hover pop-out is unchanged.

## 2. Release Admin "backend unreachable", and moving it into Settings

**Root cause, part A (the message).** Reproduced live: every Release Admin endpoint answered
200, yet the page showed "Network error — backend unreachable" three times. Release Admin is
the only page that passes TanStack Query's abort `signal` to axios. When a query is cancelled
(Refresh pressed during a poll, switching views, leaving the page, React StrictMode's dev
remount), axios rejects with `ERR_CANCELED` and no response. The interceptor in
`frontend/src/api/client.ts` treats every response-less error as a network failure.

**Root cause, part B (the status).** The Overview reports "Release worker: Unavailable"
permanently. The worker lives in `backend/ml/sanket_ml/inference/release_worker.py` and needs
`ML_RELEASE_REDIS_URL`. `backend/scripts/dev_stack.py` starts the API, ML API, forecast worker
and web app but never this worker, and compose keeps it behind the opt-in `model-release`
profile. Queued train or evaluate jobs therefore wait forever locally.

**Change.**
- The interceptor ignores cancelled requests (`axios.isCancel`), so a deliberate abort never
  produces an error toast anywhere in the app.
- `dev_stack.py` starts the release worker from the ML venv with `ML_RELEASE_REDIS_URL` set to
  the stack's Redis.
- When the worker is down, the Overview says what that means in plain words: queued training
  and evaluation wait; forecasts are unaffected.
- Settings gains an **Administration** tab, shown only to owners and admins (the existing
  `RELEASE_ADMIN_ROLES`), holding the Release Admin console unchanged. The backend keeps
  `require_admin_db` / `require_owner_db`, so permissions do not move.
- The sidebar entry is removed. `/workspace/admin` redirects to
  `/workspace/settings?tab=admin`, keeping any `view=` parameter, so old links keep working.
  Quick actions (Ctrl/⌘K) list "Model releases" for owners and admins.

## 3. Settings uses a third of the screen

**Root cause.** `SettingsPage` is wrapped in `max-w-3xl` (768 px) inside a 1480 px page, and
every card stacks in one column.

**Change, inside the existing design system.** The page uses the full content width. Each tab
lays its cards in a responsive grid: one column below `lg`, two columns from `lg`, with cards
aligned to the top (`items-start`) and one 16 px gap everywhere. Profile: Display name and
Password beside Account details. Workspace: details beside Subscription, AI assistance full
width. Industry: focus profile beside the industry card. Notifications: WhatsApp/communication
preferences beside email toggles. Administration and Network stay full width. Card padding,
type and colours are unchanged.

## 4. Sanket AI as a floating, page-aware assistant

**Today.** `AppShell` renders `<DataChat />` (a `<details>` bar) above every page except the
Dashboard, which has its own card variant. Answers come from `/ai/data-qa`, which runs the
user's own RLS-scoped read handlers and only sends aggregate numbers to the model.

**Change.**
- `AppShell` drops the bar and mounts one `AssistantLauncher`: a 48 px round button fixed
  bottom-right (above page content, below dialogs and toasts).
- Clicking opens a panel (380 × up to 600 px) without leaving the page. Header: title, the page
  it is reading ("Looking at: Stock levels"), Expand (wider and taller), Minimise (back to the
  button, conversation kept) and Close. Escape closes; focus moves into the panel on open and
  back to the button on close.
- Conversation lives in a small in-memory store keyed by tenant and user, so it survives page
  changes and is shared with the Dashboard card. Nothing is written to storage; signing out or
  switching workspace clears it.
- Page context: `assistantContextFor(pathname)` maps the route to a page id, a label and three
  suggested questions. Suggestions are written to what the pipeline can answer today (totals,
  changes over time, saved forecast); clicking one asks it.
- The request gains an optional `page` from a closed list (no free text). The planner prompt is
  told which screen the person is on, to resolve questions such as "this" or "here". Tenant and
  role checks are untouched.
- States: loading, cancelled, turned off for the workspace (existing messages), unavailable,
  no data.

Known limit, unchanged by design: the AI policy never sends product or SKU names to the outside
model, so "which products…" questions are answered in totals with a link to the page that lists
them.

## 5. Import completion screen

**Today.** Products, SKUs and Inventory use `ImportModal`, whose "done" phase sits inside the
upload layout with the template column still showing, plus a toast. The Integrations uploader
(Sales and every hub import) and Smart import show a toast and leave the dropzone open with a
"Re-import" button.

**Change.** One shared piece:
- `importOutcome(counts)` (pure function) classifies a finished import as **complete**,
  **partial** (some rows skipped or failed), **failed** (nothing written), or **nothing new**
  (every row was already imported). "Processing" is the in-flight state while the request runs;
  imports are synchronous, so the result screen only appears after the backend has answered.
- `ImportOutcomeView` renders it: status icon and headline, counts (created, updated, already
  present, skipped, failed, products created where the backend reports them), the first errors
  and warnings in a disclosure, and one primary button.
- `ImportModal` swaps its whole body for the outcome when done. **Done** closes the modal and
  refetches that page's data.
- The Integrations uploader and Smart import open the outcome in a modal. **Done** refreshes the
  workspace data and takes you to the matching page (Products, Inventory or Sales). In
  onboarding it closes and the wizard continues.
- The per-import success toasts are removed; failures keep their inline message.

## 6. Imported products collapse into "Imported items"

**Root cause.** Every file import (Integrations upload, Smart import, onboarding) ends in
`import_rows(kind="products")` in `backend/app/services/integrations/file_import.py`. It
writes each row as a SKU under one catch-all product (`external_id='__imported__'`, "Imported
items") and discards the product name and category it parsed. The header map also has no
alias for a parent-product column, so `product_external_id` in the user's `skus.csv` is
dropped. SANKET Dev Tenant has 1 product holding 2,558 SKUs (1,199 active).

**Change in the importer.**
- New canonical fields: `product` (aliases: product_external_id, product_id, parent_sku,
  parent_id, parent_code, parent_product, product_ref, product_reference) and `style` (style,
  style_no, style_code, style_number, design_no, design_number, the set Smart import already
  uses). Both feed the products destination in Smart import too.
- Each row resolves its parent product: (1) product or style code → product with that
  `external_id`; if none, an existing product with the same name and no code adopts the code;
  else a new one. (2) Otherwise the product name: the name column (or description) with trailing
  colour or size segments removed ("Printed Cotton Shirt — Black — Small" → "Printed Cotton
  Shirt"), matched case-insensitively to an existing product, else created. (3) A row with only a
  SKU code stays on the catch-all, because the file says nothing about its product.
- New products take category (default "Uncategorized") and brand from the row. An existing
  product only gains values it lacks; a file never blanks or overwrites a set value.
- SKUs keep size, colour, code, price and currency as today; the row's full name becomes the SKU
  description when the file has no description. A re-import moves a SKU to the product the file
  names; a row without product information leaves it where it is. Sales, inventory and forecasts
  reference SKUs by id and are not touched.
- `products_created` is reported (it was always 0).

**Existing data.** `python -m app.scripts.regroup_imported_skus --tenant <slug>` (dry run by
default, `--apply` to write) moves active SKUs off the catch-all using the same name rules on
their stored description. It writes a JSON backup of every SKU's previous product, records
`regrouped_from` on each SKU, writes an audit entry, deletes nothing, and leaves inactive or
unidentifiable SKUs where they are. Applied to SANKET Dev Tenant; dry run only for others.
The Products page shows SKUs still on the catch-all as a "SKUs without a product" notice with a
link, not as a product card.

## 7. Verification

- Vitest: sidebar toggling on every group, cancel-without-toast, Settings admin tab by role,
  redirect, assistant context, launcher open/minimise/expand/close and continuity across routes,
  outcome classification and each modal path.
- Pytest (testcontainers): the 3-product / 9-SKU example, linking by product code, repeat
  import without duplicates, SKU moved off the catch-all, code-only rows, name stripping, the
  remediation dry run and apply, the `page` field, the release worker in the launcher.
- Live on SANKET Dev Tenant in the in-app browser: every sidebar group, refresh, Settings at
  1280, 1536 and 1920 px, Administration tab and worker status, assistant on each module,
  imports of the example file (full, partial, failed, repeat) and the remediation result.
- Full `npm run typecheck && npm run lint && npm test` and `uv run pytest`.
