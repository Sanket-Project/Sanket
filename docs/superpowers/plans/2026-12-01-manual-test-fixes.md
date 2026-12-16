# Manual-test fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the seven issues from the 1 December manual-testing report: sidebar groups, Release Admin, Settings layout, Sanket AI, import results, and product grouping on import.

**Architecture:** Each issue is fixed where its root cause lives. Frontend fixes stay in the shared components (`Sidebar`, `api/client`, `Settings`, `AppShell`, `ImportModal`, `ImportUploader`, `SmartImport`). Product grouping is fixed in the backend importer (`file_import.import_rows`), with a one-off remediation script for existing rows. No schema migration is needed.

**Tech Stack:**
- Frontend: React 18, Vite, TypeScript, Tailwind, TanStack Query, Zustand, Vitest with Testing Library.
- Backend: FastAPI, SQLAlchemy async, PostgreSQL 16 with RLS, pytest with testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-01-manual-test-fixes-design.md`

## Global Constraints

- Do not hardcode data, fabricate API responses, or bypass validation.
- Tenant isolation stays enforced by RLS. Every database access goes through `db.session(tenant_id)` or an existing tenant-scoped handler.
- Never delete or overwrite tenant data without a backup. The remediation runs as a dry run by default and writes a JSON backup before `--apply`.
- Keep the existing design system: `Card`, `Button`, `Modal`, `MetricTile`, and surface and colour tokens. No new visual language.
- Commits use pathspecs only (`git commit -- <paths>`). Never `git add -A`, because the tree holds other sessions' uncommitted WIP.
- Run Vitest with `npm test -- <file>` from `frontend/`.
- Run pytest with `uv run pytest <file>` from `backend/`. Docker Desktop must be running.

---

### Task 1: Sidebar groups toggle on every click

**Files:**
- Modify: `frontend/src/components/layout/Sidebar.tsx` (`NavParent`, the `Sidebar` open-set state)
- Test: `frontend/src/components/layout/Sidebar.test.tsx` ("Sidebar groups")

**Interfaces:** Produces nothing that other tasks use.

- [ ] **Step 1: Write the failing tests.** Add these to "Sidebar groups":

```tsx
it("folds the group of the page you are on when you click it, and opens it again", () => {
  renderAt("/workspace/products");
  const catalog = screen.getByRole("button", { name: /Catalog/ });
  expect(catalog).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(catalog);
  expect(catalog).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("link", { name: "SKUs" })).not.toBeInTheDocument();
  fireEvent.click(catalog);
  expect(catalog).toHaveAttribute("aria-expanded", "true");
});

it.each([["/workspace/alerts", /Inventory/], ["/workspace/trends", /Analytics/], ["/workspace/integrations", /Data & connections/]])(
  "folds every group the same way (%s)", (path, name) => {
    renderAt(path);
    const button = screen.getByRole("button", { name });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

it("keeps a folded group marked when it holds the current page", () => {
  renderAt("/workspace/skus");
  const catalog = screen.getByRole("button", { name: /Catalog/ });
  fireEvent.click(catalog);
  expect(catalog).toHaveAttribute("data-active", "true");
});

it("remembers a folded current group across a refresh", () => {
  const first = renderAt("/workspace/products");
  fireEvent.click(screen.getByRole("button", { name: /Catalog/ }));
  first.unmount();
  renderAt("/workspace/products");
  expect(screen.getByRole("button", { name: /Catalog/ })).toHaveAttribute("aria-expanded", "false");
});
```

On refresh, the group opens automatically only when the route *enters* the group. A remembered fold survives a reload on the same page, because the last path seen is stored with the open set.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm test -- src/components/layout/Sidebar.test.tsx`. Expected: the new tests FAIL on `aria-expanded`.

- [ ] **Step 3: Implement.**

In `NavParent`:

```tsx
const expanded = open;
<button ... data-active={childActive ? "true" : undefined} aria-expanded={expanded} onClick={onToggle}
  className={clsx(..., childActive ? "font-semibold text-accent" : ...)}>
```

In `Sidebar`, open the group that contains the route each time the route enters a different group:

```tsx
const groupOfPath = (path: string) => groups.flatMap((g) => g.entries).find((e) => e.children?.some((c) => leafActive(c, path)))?.id ?? null;
const LAST_KEY = "sanket.nav.lastGroup";
useEffect(() => {
  const id = groupOfPath(pathname);
  const last = readLastGroup();
  writeLastGroup(id);
  if (!id || id === last) return;            // same group as before (or a refresh on it): respect the person's fold
  setOpenGroups((ids) => { if (ids.includes(id)) return ids; const next = [...ids, id]; writeOpenGroups(next); return next; });
}, [pathname]);
```

The initial state must already include the route's group on first visit, so the first paint is right: `useState(() => initialOpen(pathname))`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run the same command, which runs the whole file. Expected: all tests PASS. The existing "opens the group of the page you are on" test still passes.

### Task 2: Release Admin (no false "unreachable" error; worker in dev stack; moved into Settings)

**Files:**
- Modify: `frontend/src/api/client.ts` (ignore cancels)
- Create: `frontend/src/api/client.test.ts`
- Modify: `backend/scripts/dev_stack.py` (release worker spec)
- Test: `backend/tests/test_dev_stack.py` (create it, or extend the existing one)
- Modify: `frontend/src/pages/ReleaseAdmin.tsx` (export the embeddable console; worker-down note)
- Modify: `frontend/src/pages/Settings.tsx` (Administration tab)
- Modify: `frontend/src/App.tsx` (redirect `/workspace/admin`)
- Modify: `frontend/src/config/navigation.ts` (drop the sidebar entry; add a role-gated hidden route for quick actions)
- Tests: `frontend/src/pages/Settings.test.tsx`, `frontend/src/config/navigation.test.ts`

**Interfaces:**
- Produces `ReleaseAdminConsole` (no props), the console without its page header, for Settings.
- Produces `HiddenRoute.roles?: UserRole[]`, honoured by `allDestinations`.

- [ ] **Step 1: Write the failing tests.**
  - `client.test.ts`: reject a request with `new axios.CanceledError()` through the response interceptor, and assert `toast.error` is not called. A response-less non-cancel error still toasts "Network error — backend unreachable".
  - Settings test:
    - owner sees the "Administration" tab; viewer and member do not;
    - `?tab=admin` as viewer falls back to Profile.
  - Navigation test:
    - no `release-admin` sidebar entry;
    - `allDestinations("fashion","owner")` includes "Model releases" → `/workspace/settings?tab=admin`;
    - `allDestinations("fashion","viewer")` does not.
  - App redirect test: `/workspace/admin?view=jobs` lands on `/workspace/settings?tab=admin&view=jobs`.
  - `test_dev_stack.py`: `build_specs()` includes a `release-worker` spec running `-m arq sanket_ml.inference.release_worker.WorkerSettings` with `ML_RELEASE_REDIS_URL` equal to the stack's `REDIS_URL`.

- [ ] **Step 2: Run the tests and confirm they fail.**

- [ ] **Step 3: Implement.**
  - **Interceptor.** First line in the error handler: `if (axios.isCancel(error)) return Promise.reject(error);`
  - **dev_stack.** Add a spec after the forecast worker:
    - `name="release-worker"`
    - `cmd=[ml_python, "-m", "arq", "sanket_ml.inference.release_worker.WorkerSettings"]`
    - `cwd=ROOT/"backend"/"ml"`
    - env: `service_environment()` plus `ML_RELEASE_REDIS_URL = env["REDIS_URL"]`
    - no port.
  - **Settings.**
    - `type Tab = ... | "admin"`.
    - The Administration tab shows only when `RELEASE_ADMIN_ROLES.includes(role)`. It renders `<Suspense><ReleaseAdminConsole/></Suspense>`, lazy-loaded so Astryx stays out of the Settings chunk.
    - `setTab` keeps `view` only for the admin tab.
  - **ReleaseAdmin.tsx.**
    - Split `ReleaseAdminPage` into `ReleaseAdminConsole`: Theme, RoleGuard and Console, without the `h1` (Settings supplies the heading).
    - Keep `ReleaseAdminPage` as a redirect component.
    - When `health.worker` is not ok, the Overview shows: "Training and evaluation jobs wait in the queue until the release worker is running. Forecasts are not affected."
  - **App.tsx.** `<Route path="admin" element={<AdminRedirect/>}/>`, where `AdminRedirect` reads `view` and calls `<Navigate replace to={`/workspace/settings?tab=admin${view ? `&view=${view}` : ""}`}/>`.

- [ ] **Step 4: Run the tests and confirm they pass.** Then run `npm test -- src/pages src/config src/api`.

### Task 3: Settings uses the page width

**Files:**
- Modify: `frontend/src/pages/Settings.tsx`
- Test: `frontend/src/pages/Settings.test.tsx`

**Interfaces:** None.

- [ ] **Step 1: Write the failing test.** The root has no `max-w-3xl`. The profile panel renders a grid with classes `lg:grid-cols-2` and `items-start`.
- [ ] **Step 2: Run the test and confirm it fails.**
- [ ] **Step 3: Implement.**
  - Root: `<div className="space-y-6">`.
  - Each tab panel: `<div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">`.
  - Cards that should span both columns get `lg:col-span-2`: AI assistance, Network, Administration, and the industry catalogue card if it is long.
  - Profile: Display name, Account details, and Password & Security.
- [ ] **Step 4: Run the test and confirm it passes.** Check the layout live at 1280, 1536 and 1920 px in Task 7.

### Task 4: Floating, page-aware Sanket AI

**Files:**
- Create: `frontend/src/stores/assistant.ts`, a Zustand store `{ scope, open, expanded, history, ask(question) … }`
- Create: `frontend/src/components/ai/assistantContext.ts`, providing `assistantContextFor(pathname): { page: AssistantPage; label: string; suggestions: string[] }`
- Create: `frontend/src/components/ai/AssistantLauncher.tsx`
- Modify: `frontend/src/components/ai/DataChat.tsx` (state lives in the store; remove the `panel` variant)
- Modify: `frontend/src/components/layout/AppShell.tsx` (remove `<DataChat/>`; mount `<AssistantLauncher/>`)
- Modify: `frontend/src/api/aiInteractive.ts` (`question(text, signal, language, page?)`)
- Modify: `backend/app/routers/ai_interactive.py`, `backend/app/services/llm/interactive.py`, `backend/app/services/llm/interactive_service.py` (optional `page` closed enum, passed into the planner prompt)
- Tests:
  - `frontend/src/components/ai/AssistantLauncher.test.tsx`
  - `frontend/src/components/ai/assistantContext.test.ts`
  - update `Interactive.test.tsx` and `AppShell.test.tsx`
  - a backend test next to the existing `ai_interactive` tests

**Interfaces:**
- `type AssistantPage = "dashboard" | "forecasts" | "buying_sheet" | "decisions" | "products" | "skus" | "inventory" | "alerts" | "sales" | "trends" | "roi" | "data" | "other"`
- Backend: `InteractiveBody.page: Literal[...] | None = None`, the same values.

- [ ] **Step 1: Write the failing tests.**
  - **Context:** `assistantContextFor("/workspace/inventory").page === "inventory"`. Each page has 3 suggestions. Unknown paths return `other`.
  - **Launcher:**
    - The button "Open Sanket AI" opens the dialog "Sanket AI" with "Looking at: Stock levels".
    - Clicking a suggestion calls `api.question(text, signal, "en", "inventory")`.
    - Minimise keeps the history, and reopening shows it.
    - Expand toggles the `data-expanded` attribute.
    - Close and Escape both close the dialog and return focus to the launcher.
    - History survives a route change (render inside `MemoryRouter`, navigate).
    - Switching tenant clears the history.
  - **AppShell:** no chat bar on any page; the launcher is present.
  - **Backend:** `page="inventory"` is accepted and appears in the planner message. `page="../etc"` returns 422.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement.** Follow spec §4. The panel is a `role="dialog"` that is not modal (`aria-modal` false):
  - fixed at `bottom-4 right-4`, `z-40` (toasts and the Modal sit above);
  - width `min(380px, 100vw - 2rem)`, height `min(600px, 100dvh - 6rem)`;
  - expanded: `min(720px, …)` and `min(800px, …)`.

  The store is keyed by `${tenantId}:${userId}`. When the scope changes, it resets.
- [ ] **Step 4: Run the tests and confirm they pass.** Then run `npm test -- src/components/ai src/components/layout` and `uv run pytest tests -k interactive`.

### Task 5: Shared import result screen

**Files:**
- Create: `frontend/src/components/imports/importOutcome.ts`
  - `importOutcome(c: OutcomeCounts): "complete" | "partial" | "failed" | "nothing_new"`
  - `outcomeFromUpload(r: UploadResult)`
  - `outcomeFromModal(r: ImportResult)`
  - `outcomeFromPlan(r: PlanConfirmResult)`
- Create: `frontend/src/components/imports/ImportOutcomeView.tsx`, providing `<ImportOutcomeView outcome counts errors warnings />`
- Create: `frontend/src/components/imports/ImportOutcomeModal.tsx`, a `Modal` wrapper with a Done button
- Modify:
  - `frontend/src/components/ui/ImportModal.tsx`
  - `frontend/src/components/integrations/ImportUploader.tsx`
  - `frontend/src/components/integrations/SmartImport.tsx`
  - `frontend/src/pages/Integrations.tsx`
  - `frontend/src/pages/Products.tsx`
  - `frontend/src/pages/Skus.tsx`
  - `frontend/src/pages/Inventory.tsx` (drop success toasts; refetch on Done)
- Tests:
  - `importOutcome.test.ts`
  - `ImportOutcomeView.test.tsx`
  - update `ImportModal.test.tsx` and `Integrations.test.tsx`
  - an `ImportUploader` test

**Interfaces:**

```ts
export interface OutcomeCounts { created: number; updated: number; unchanged: number; skipped: number; failed: number; productsCreated?: number }
export type Outcome = "complete" | "partial" | "failed" | "nothing_new";
export function importOutcome(c: OutcomeCounts): Outcome {
  const written = c.created + c.updated;
  if (written === 0 && c.unchanged > 0 && c.failed === 0) return "nothing_new";
  if (written === 0 && c.unchanged === 0) return "failed";
  return c.skipped + c.failed > 0 ? "partial" : "complete";
}
```

`outcomeFromUpload` maps counts by kind:
- sales: created = `rows_inserted`; updated = `rows_updated`; unchanged = `rows_unchanged`.
- products: created = `skus_created`; updated = `rows_imported - skus_created`; unchanged = 0.
- inventory: created = `inventory_rows`.

In every case, skipped = `rows_skipped` and failed = 0.

The uploader's accepted-rows check uses `rows_imported` for products, so a repeat import is not called "No rows were accepted".

- [ ] **Step 1: Write the failing tests.**
  - The classifier table: complete, partial, failed, nothing_new.
  - The view: renders the headline per outcome and the counts.
  - ImportModal: after import the template column is gone, "Done" is the only footer button, and clicking it calls `onClose` and the new optional `onDone`.
  - UploadPanel: after upload a dialog "Import complete" shows counts. Done invalidates queries, calls `onDone`, and navigates to `/workspace/products` for kind products.
  - No `toast.success` is called.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement.** Follow spec §5. Products, SKUs and Inventory pass `onDone={() => void refetch()}`, using `queryClient.invalidateQueries` for their keys, and remove their `toast.success` lines.
- [ ] **Step 4: Run the tests and confirm they pass.**

### Task 6: Imports create real products and link SKUs (with remediation)

**Files:**
- Modify: `backend/app/services/integrations/file_import.py`
  - `_ALIASES`: add `product` and `style`
  - `map_product_row`: add `_product_code`, `_product_name` and `_name_supplied`
  - new `product_name_from_label()`
  - new `_resolve_products()`
  - in `import_rows`, the products branch sets `product_id`
- Modify: `backend/app/services/integrations/import_plan.py`, where `DESTINATION_FIELDS["products"]` gains `"product"` and `"style"`
- Modify: `frontend/src/components/integrations/SmartImport.tsx` (FIELDS mirror) and `ImportUploader.tsx` (LEGACY_FIELDS products)
- Create: `backend/app/scripts/regroup_imported_skus.py`
- Modify: `frontend/src/pages/Products.tsx`, so the catch-all shows as a "SKUs without a product" notice
- Tests:
  - `backend/tests/integrations/test_import_product_grouping.py` (create it)
  - `backend/tests/scripts/test_regroup_imported_skus.py`
  - `frontend/src/pages/Products.test.tsx`

**Interfaces:**
- `product_name_from_label(label: str, *, size: str | None, color: str | None) -> str` is a pure function. It removes trailing segments separated by ` - `, ` – `, ` — `, ` / ` or ` | ` when the segment equals the row's size or colour (casefolded) or is a known size token. It never returns an empty string.
- `async def _resolve_products(session, tenant_id, industry, rows) -> tuple[dict[int, uuid.UUID], int]` maps a row index to a product id and returns the number of products created.
- `regroup(session, tenant_id, *, apply: bool) -> dict` is shared by the script and its tests.

- [ ] **Step 1: Write the failing tests.**
  - **Example.** A file with 9 rows (3 shirts × S/M/L, with name, category, brand, size, colour, price and sku columns) gives 3 products and 9 SKUs. Each product has 3 SKUs, `products_created == 3`, and nothing is on the catch-all.
  - **Linking.** The user's `skus.csv` shape (`product_external_id, sku_code, description`), with 2 products already present with those external ids, links each SKU to its product and creates no new products.
  - **Repeat.** Importing the same file twice gives no new products or SKUs, `products_created == 0` and the same product ids.
  - **Moving.** A SKU created on the catch-all moves to the named product on re-import. Its sales rows still reference the same `sku_id`.
  - **Code only.** A code-only file (just `sku` and `price`) leaves its SKUs on the catch-all.
  - **Name stripping.** "Printed Cotton Shirt — Black — Small" with size Small and colour Black gives "Printed Cotton Shirt". "Ishani Denim Cropped Bottoms - Emerald / L" gives "Ishani Denim Cropped Bottoms". "T-Shirt" stays "T-Shirt".
  - **Values kept.** An existing product's brand and category are never overwritten by a different value.
  - **Remediation, dry run.** Reports the planned moves and writes nothing.
  - **Remediation, apply.** Moves active catch-all SKUs, records `regrouped_from`, leaves inactive SKUs, deletes nothing, and writes the backup file.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement.** Follow spec §6.
- [ ] **Step 4: Run the tests and confirm they pass.** Then run `uv run pytest tests -k "import or smart or catalog"`.

### Task 7: Full verification on SANKET Dev Tenant

- [ ] Run `cd frontend && npm run typecheck && npm run lint && npm test`.
- [ ] Run `cd backend && uv run pytest`, and compare against the known baseline in memory: 1800/1800 after the 30 Nov fixes.
- [ ] Restart the dev stack (`python backend/scripts/dev_stack.py`) and check that the release worker starts. Release Admin should report the worker as available.
- [ ] Do a live check in the in-app browser on `sanket-dev`:
  - every sidebar group, plus a refresh;
  - Settings at 1280, 1536 and 1920 px;
  - the Administration tab, including the `view` redirect;
  - the assistant on Dashboard, Products, SKUs, Inventory, Sales and Forecasts;
  - the example import (complete, then repeat for nothing new, a partial file, and an invalid file).
- [ ] Back up the tenant data, then run the remediation dry run on `sanket-dev`, then `--apply`. Afterwards, verify that the product count, SKUs per product, sales row count and forecast row count are unchanged per `sku_id`.
- [ ] Reset the viewport emulation.
