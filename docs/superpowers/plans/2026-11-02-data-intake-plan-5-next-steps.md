# Data Intake Agent, Plan 5: Next Steps and the AI Offer

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After an import, tell the user what's working and what to upload next, and offer AI at the moment the agent gets stuck.

**Architecture:** File-level notes join the report as closed codes. `NextSteps` reads the existing `/onboarding/readiness` endpoint, so it only reports what real rows prove. `AiOffer` reads `/ai/settings`, which gains `choice_made` and `configured`, and saves through the existing audited `PolicyStore.configure`.

**Tech Stack:** Python 3.11+, FastAPI, pytest, React, TanStack Query, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-data-intake-agent-design.md`

**Depends on:** Plans 1 to 4, including `build_report`, `SmartImport`, `importCopy.ts`, `AddDataDialog`.

## Global Constraints

- Work on branch `feature/data-intake-agent`. Nothing is pushed or merged.
- Commit by explicit path: `git add <paths>` then `git commit -m "..." -- <paths>`. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Backend tests need Docker Desktop running. Run them from `backend/` with `uv run pytest`. Frontend commands run from `frontend/`.
- Nothing is marked done because a button was pressed. Next steps come from real rows only.
- The AI offer shows only to an owner or admin, only when `ai_enabled` was never set, only when the sharing level is not `disabled`, and only when an AI key is configured.
- Accepting the offer changes `ai_enabled` and `ai_import_plan` only. The sharing level stays as it is.
- `localStorage` access is wrapped in try/catch, and is used only to remember a dismissal.
- Icons come only from `@/components/ui/icons`.

---

### Task 1: Add file-level notes to the report

**Files:**
- Modify: `backend/app/services/integrations/import_report.py`
- Modify: `frontend/src/components/integrations/importCopy.ts`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `backend/tests/test_import_report.py`, `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Produces: `report["notes"]`, a list drawn from `totals_only`, `no_location`, `no_cost`. `FILE_NOTES` in `importCopy.ts`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_import_report.py`:

```python
def test_notes_say_what_this_file_cannot_tell_us():
    columns, records = setup(("SKU", "Qty"), [("A-1", 4)])
    period = {"start": "2026-01-01", "end": "2026-10-25"}
    notes = report_for(columns, records, decide({"sku": "c1", "quantity": "c2"}, ("period_sales",), period=period))["notes"]
    assert notes == ["totals_only", "no_location"]


def test_a_location_column_clears_its_note():
    columns, records = setup(("SKU", "Available Stock", "Warehouse"), [("A-1", 4, "WH")])
    assert report_for(columns, records)["notes"] == []


def test_a_catalogue_without_cost_says_so():
    columns, records = setup(("SKU", "Brand"), [("A-1", "Acme")])
    assert report_for(columns, records, decide({"sku": "c1", "brand": "c2"}, ("products",)))["notes"] == ["no_cost"]


def test_a_catalogue_with_cost_has_no_note():
    columns, records = setup(("SKU", "Cost Price"), [("A-1", 100)])
    assert report_for(columns, records, decide({"sku": "c1", "unit_cost": "c2"}, ("products",)))["notes"] == []
```

Append to `SmartImport.test.tsx`:

```tsx
it("says what a file cannot tell us", async () => {
  const card = await planOne({ report: { ...report, notes: ["totals_only"] } });
  expect(card).toHaveTextContent("This file has totals but no dates");
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_import_report.py -k note -q`
Run: `npx vitest run src/components/integrations/SmartImport.test.tsx -t "cannot tell"`
Expected: both FAIL.

- [ ] **Step 3: Add the notes**

In `backend/app/services/integrations/import_report.py`, add above `build_report`:

```python
def _notes(decision) -> list[str]:
    destinations, mapping = decision["destinations"], decision["mapping"]
    notes = []
    if "period_sales" in destinations:
        notes.append("totals_only")
    if {"inventory", "sales", "period_sales"} & set(destinations) and "warehouse" not in mapping:
        notes.append("no_location")
    if "products" in destinations and "unit_cost" not in mapping:
        notes.append("no_cost")
    return notes
```

Replace `"notes": []` in `build_report` with `"notes": _notes(decision)`.

- [ ] **Step 4: Add the words and show them**

In `importCopy.ts`, add:

```ts
export const FILE_NOTES: Record<string, string> = {
  totals_only: "This file has totals but no dates, so we'll store them as totals for the period. Daily trends and forecasts need dated sales.",
  no_location: "There's no store or warehouse column, so everything counts as one location.",
  no_cost: "There's no cost price, so profit and order value can't be worked out for these items yet.",
};
```

In `SmartImport.tsx`, import `FILE_NOTES` and add below the `UsedColumns` line:

```tsx
      {evaluation.report.notes.map((note) => <p key={note} className="text-xs text-content-muted">{FILE_NOTES[note]}</p>)}
```

- [ ] **Step 5: Run the tests**

Run: `uv run pytest tests/test_import_report.py tests/test_smart_import.py -q`
Run: `npx vitest run src/components/integrations`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/services/integrations/import_report.py backend/tests/test_import_report.py frontend/src/components/integrations/importCopy.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): say what a file cannot tell us

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/integrations/import_report.py backend/tests/test_import_report.py frontend/src/components/integrations/importCopy.ts frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 2: Show what to upload next

**Files:**
- Create: `frontend/src/components/integrations/NextSteps.tsx`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Modify: `frontend/src/components/integrations/SmartImport.test.tsx`, `AddDataDialog.test.tsx`
- Modify: `frontend/src/pages/Integrations.test.tsx`, `frontend/src/pages/onboarding/StepData.test.tsx`

**Interfaces:**
- Consumes: `readinessApi.get()`, `ReadinessResponse`.
- Produces: `NextSteps({ imported }: { imported: number })`.

- [ ] **Step 1: Wrap the tests**

`SmartImport` now uses TanStack Query and router links after an import. At the top of `SmartImport.test.tsx` and `AddDataDialog.test.tsx`, replace the `render` import:

```tsx
import { render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement, ReactNode } from "react";
```

```tsx
function Providers({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: Providers });
```

In `SmartImport.test.tsx`, also mock the readiness API:

```tsx
const readiness = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/api/onboarding", () => ({ readinessApi: readiness }));
```

In `AddDataDialog.test.tsx`, `Integrations.test.tsx` and `StepData.test.tsx`, keep the rest of that module real, and leave the readiness call pending so those tests stay offline:

```tsx
vi.mock("@/api/onboarding", async (original) => ({
  ...(await original<typeof import("@/api/onboarding")>()),
  readinessApi: { get: vi.fn(() => new Promise(() => {})) },
}));
```

- [ ] **Step 2: Write the failing tests**

Append to `SmartImport.test.tsx`:

```tsx
const milestone = (key: string, done: boolean, blocking: boolean) => ({
  key, day: 1, label: `Label ${key}`, done, blocking, detail: `Detail ${key}`,
  action: done ? null : `Do ${key}`, action_route: done ? null : `/go/${key}`, metrics: {},
});

async function importOne() {
  const card = await planOne({});
  await userEvent.click(within(card).getByRole("button", { name: "Import this file" }));
  return card;
}

it("shows what to upload next, from real readiness, after an import", async () => {
  readiness.get.mockResolvedValue({ milestones_done: 1, milestones_total: 4, milestones: [
    milestone("stock", true, true), milestone("sales", false, true), milestone("cost", false, false),
    milestone("clean", false, false), milestone("extra", false, false),
  ] });
  await importOne();
  const next = await screen.findByRole("region", { name: "What to do next" });
  expect(next).toHaveTextContent("Label stock");
  expect(next).toHaveTextContent("Detail sales");
  expect(within(next).getByRole("link", { name: "Do sales" })).toHaveAttribute("href", "/go/sales");
  expect(within(next).queryByText("Label extra")).toBeNull();
});

it("says nothing about next steps before anything is imported", async () => {
  await planOne({});
  expect(readiness.get).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "What to do next" })).toBeNull();
});

it("stays quiet when readiness cannot be loaded", async () => {
  readiness.get.mockRejectedValue(new Error("down"));
  const card = await importOne();
  await within(card).findByText(/Imported/);
  expect(screen.queryByRole("region", { name: "What to do next" })).toBeNull();
});

it("says when nothing is left to do", async () => {
  readiness.get.mockResolvedValue({ milestones_done: 1, milestones_total: 1, milestones: [milestone("stock", true, true)] });
  await importOne();
  expect(await screen.findByRole("region", { name: "What to do next" })).toHaveTextContent("You've added everything we need");
});
```

- [ ] **Step 3: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/SmartImport.test.tsx`
Expected: the new tests FAIL. No region is found.

- [ ] **Step 4: Write the panel**

Create `frontend/src/components/integrations/NextSteps.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { readinessApi } from "@/api/onboarding";
import { CheckCircle } from "@/components/ui/icons";

const SHOWN = 3;

/** What real rows now support, and what to add. Reads readiness, so it can't claim more than the data shows. */
export function NextSteps({ imported }: { imported: number }) {
  const { data } = useQuery({ queryKey: ["onboarding-readiness", "next-steps", imported], queryFn: readinessApi.get });
  if (!data) return null;
  const done = data.milestones.filter((m) => m.done);
  const open = data.milestones.filter((m) => !m.done).sort((a, b) => Number(b.blocking) - Number(a.blocking)).slice(0, SHOWN);
  return <section aria-label="What to do next" className="space-y-3 rounded-xl border border-line bg-surface-2 p-3 text-xs">
    {done.length > 0 && <div>
      <p className="t-label">Working now</p>
      <ul className="mt-1 space-y-1">{done.slice(-SHOWN).map((m) =>
        <li key={m.key} className="flex items-center gap-1"><CheckCircle size={14} aria-hidden="true" />{m.label}</li>)}</ul>
    </div>}
    {open.length === 0 ? <p className="t-card">You've added everything we need for now.</p> : <div>
      <p className="t-label">To get more from SANKET</p>
      <ul className="mt-1 space-y-2">{open.map((m) => <li key={m.key} className="min-w-0">
        <span className="font-medium text-content">{m.label}</span>
        <span className="block text-content-muted">{m.detail}</span>
        {m.action && m.action_route && <Link to={m.action_route} className="underline">{m.action}</Link>}
      </li>)}</ul>
    </div>}
  </section>;
}
```

- [ ] **Step 5: Show it after an import**

In `SmartImport.tsx`, import `NextSteps`, add a counter, and count every successful import:

```tsx
  const [imported, setImported] = useState(0);

  function done(result: PlanConfirmResult) {
    setImported((n) => n + 1);
    onImported?.(result);
  }
```

In `confirm`, replace `onImported?.(result);` with `done(result);`. Pass `onImported={done}` to `RetailV2Card`.

Render at the bottom of the returned markup, after the "Import all ready files" button:

```tsx
    {imported > 0 && <NextSteps imported={imported} />}
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/components/integrations src/pages/Integrations.test.tsx src/pages/onboarding/StepData.test.tsx && npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/integrations/NextSteps.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx frontend/src/components/integrations/AddDataDialog.test.tsx frontend/src/pages/Integrations.test.tsx frontend/src/pages/onboarding/StepData.test.tsx
git commit -m "feat(import): show what to upload next after an import

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/integrations/NextSteps.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx frontend/src/components/integrations/AddDataDialog.test.tsx frontend/src/pages/Integrations.test.tsx frontend/src/pages/onboarding/StepData.test.tsx
```

---

### Task 3: Report whether AI can be offered

**Files:**
- Modify: `backend/app/services/llm/policy.py`
- Modify: `backend/app/routers/ai.py`
- Test: `backend/tests/test_ai_offer_settings.py` (create)

**Interfaces:**
- Produces: `GET` and `PUT /ai/settings` return `choice_made: bool` and `configured: bool`.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/test_ai_offer_settings.py`:

```python
SETTINGS = "/api/v1/ai/settings"
OFF = {"enabled": False, "tasks": {}, "sharing": "headers_only", "aggregate_context": False, "product_names": False}


async def test_a_new_workspace_has_made_no_choice(client, signed_in_workspace):
    _, headers = await signed_in_workspace("fashion")
    body = (await client.get(SETTINGS, headers=headers)).json()
    assert body["choice_made"] is False
    assert body["enabled"] is False


async def test_turning_ai_off_on_purpose_counts_as_a_choice(client, signed_in_workspace):
    _, headers = await signed_in_workspace("fashion")
    assert (await client.put(SETTINGS, headers=headers, json=OFF)).status_code == 200
    assert (await client.get(SETTINGS, headers=headers)).json()["choice_made"] is True


async def test_settings_say_whether_an_ai_key_is_configured(client, signed_in_workspace, monkeypatch):
    from pydantic import SecretStr

    from app import routers
    _, headers = await signed_in_workspace("fashion")

    class Configured:
        deepseek_api_key = SecretStr("test-key")

    class Empty:
        deepseek_api_key = SecretStr("   ")

    monkeypatch.setattr(routers.ai, "get_settings", lambda: Configured)
    assert (await client.get(SETTINGS, headers=headers)).json()["configured"] is True
    monkeypatch.setattr(routers.ai, "get_settings", lambda: Empty)
    assert (await client.get(SETTINGS, headers=headers)).json()["configured"] is False


async def test_pharma_starts_with_sharing_disabled(client, signed_in_workspace):
    _, headers = await signed_in_workspace("pharma")
    assert (await client.get(SETTINGS, headers=headers)).json()["sharing"] == "disabled"
```

If `signed_in_workspace("pharma")` needs a different industry code, use the code in `app/models/enums.py`.

- [ ] **Step 2: Run them and watch them fail**

Run: `uv run pytest tests/test_ai_offer_settings.py -q`
Expected: FAIL with `KeyError: 'choice_made'`.

- [ ] **Step 3: Add the fields**

In `backend/app/services/llm/policy.py`, add to the dict `describe` returns:

```python
                    "choice_made": "ai_enabled" in (flags or {}),
```

In `backend/app/routers/ai.py`, add near the top:

```python
from app.config import get_settings
```

Add above the two settings routes:

```python
def _with_availability(description: dict) -> dict:
    key = get_settings().deepseek_api_key
    return {**description, "configured": key is not None and bool(key.get_secret_value().strip())}
```

Wrap both returns:

```python
        return _with_availability(await PolicyStore(request.app.state.db).describe(ctx))
```

```python
        return _with_availability(await store.describe(ctx))
```

- [ ] **Step 4: Run the tests**

Run: `uv run pytest tests/test_ai_offer_settings.py tests/llm -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/llm/policy.py backend/app/routers/ai.py backend/tests/test_ai_offer_settings.py
git commit -m "feat(ai): report whether AI can be offered to a workspace

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/services/llm/policy.py backend/app/routers/ai.py backend/tests/test_ai_offer_settings.py
```

---

### Task 4: Offer AI when the agent is stuck

**Files:**
- Modify: `frontend/src/api/ai.ts`
- Create: `frontend/src/components/integrations/AiOffer.tsx`
- Modify: `frontend/src/components/integrations/SmartImport.tsx`
- Test: `frontend/src/components/integrations/AiOffer.test.tsx` (create)
- Test: `frontend/src/components/integrations/SmartImport.test.tsx`

**Interfaces:**
- Consumes: `aiApi.settings()`, `aiApi.saveSettings(body)`. `/ai/settings` rejects unknown keys, so only the five writable keys are sent.
- Produces: `AiOffer({ onEnabled }: { onEnabled: () => void })`.

- [ ] **Step 1: Write the failing tests**

Create `frontend/src/components/integrations/AiOffer.test.tsx`:

```tsx
import { render as rtlRender, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { AiOffer } from "./AiOffer";

const api = vi.hoisted(() => ({ settings: vi.fn(), saveSettings: vi.fn() }));
vi.mock("@/api/ai", () => ({ aiApi: api }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const fresh = { enabled: false, sharing: "headers_only", tasks: { import_plan: false, onboarding: true },
  aggregate_context: false, product_names: false, can_manage: true, choice_made: false, configured: true };

function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
const render = (onEnabled = vi.fn()) => rtlRender(<AiOffer onEnabled={onEnabled} />, { wrapper: Providers });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.settings.mockResolvedValue(fresh);
  api.saveSettings.mockResolvedValue({ ...fresh, enabled: true, choice_made: true });
});

it("says exactly what would be shared at headers level", async () => {
  render();
  expect(await screen.findByRole("region", { name: "AI help" })).toHaveTextContent("your column names and types, never the data in them");
});

it("says what redacted sharing includes", async () => {
  api.settings.mockResolvedValue({ ...fresh, sharing: "redacted_samples" });
  render();
  expect(await screen.findByRole("region", { name: "AI help" })).toHaveTextContent("coded placeholders for a few rows");
});

it("turns on only this task, keeps the rest, and re-reads the files", async () => {
  const onEnabled = vi.fn();
  render(onEnabled);
  await userEvent.click(await screen.findByRole("button", { name: "Turn on AI help" }));
  await waitFor(() => expect(onEnabled).toHaveBeenCalled());
  expect(api.saveSettings).toHaveBeenCalledWith({ enabled: true, sharing: "headers_only",
    tasks: { import_plan: true, onboarding: true }, aggregate_context: false, product_names: false });
});

it.each([
  ["viewers and analysts", { can_manage: false }],
  ["a workspace that already has AI", { enabled: true }],
  ["a workspace that chose to turn it off", { choice_made: true }],
  ["sharing disabled", { sharing: "disabled" }],
  ["no AI key", { configured: false }],
])("stays hidden for %s", async (_, change) => {
  api.settings.mockResolvedValue({ ...fresh, ...change });
  render();
  await waitFor(() => expect(api.settings).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByRole("region", { name: "AI help" })).toBeNull();
});

it("remembers a dismissal", async () => {
  render();
  await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
  expect(screen.queryByRole("region", { name: "AI help" })).toBeNull();
  rtlRender(<AiOffer onEnabled={vi.fn()} />, { wrapper: Providers });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByRole("region", { name: "AI help" })).toBeNull();
});

it("still works when browser storage is blocked", async () => {
  const blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  render();
  expect(await screen.findByRole("region", { name: "AI help" })).toBeInTheDocument();
  blocked.mockRestore();
});
```

Append to `SmartImport.test.tsx`:

```tsx
const ai = vi.hoisted(() => ({ settings: vi.fn(), saveSettings: vi.fn() }));
vi.mock("@/api/ai", () => ({ aiApi: ai }));

it("offers AI when a column is unclear, and plans again once it is on", async () => {
  ai.settings.mockResolvedValue({ enabled: false, sharing: "headers_only", tasks: {}, aggregate_context: false,
    product_names: false, can_manage: true, choice_made: false, configured: true });
  ai.saveSettings.mockResolvedValue({});
  await planOne({ report: asking });
  expect(api.planImport).toHaveBeenCalledTimes(1);
  await userEvent.click(await screen.findByRole("button", { name: "Turn on AI help" }));
  await waitFor(() => expect(api.planImport).toHaveBeenCalledTimes(2));
});

it("does not offer AI when nothing is unclear", async () => {
  await planOne({});
  expect(ai.settings).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/components/integrations/AiOffer.test.tsx`
Expected: FAIL, because the module does not exist.

- [ ] **Step 3: Extend the type**

In `frontend/src/api/ai.ts`, add to `AISettingsValue`:

```ts
  /** True once an admin has turned AI on or off here, including off on purpose. */
  choice_made?: boolean;
  /** True when this deployment has an AI key. */
  configured?: boolean;
```

- [ ] **Step 4: Write the offer**

Create `frontend/src/components/integrations/AiOffer.tsx`:

```tsx
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { aiApi, type AISettingsValue } from "@/api/ai";
import { Button } from "@/components/ui/Button";
import { Sparkles } from "@/components/ui/icons";
import { getErrorMessage } from "@/utils/errors";

const DISMISSED = "sanket.ai-offer.dismissed";
const SHARED: Record<AISettingsValue["sharing"], string> = {
  disabled: "",
  headers_only: "your column names and types, never the data in them",
  redacted_samples: "your column names and types, plus coded placeholders for a few rows, never the real values",
};

function wasDismissed() {
  try { return localStorage.getItem(DISMISSED) === "1"; } catch { return false; }
}

function rememberDismissal() {
  try { localStorage.setItem(DISMISSED, "1"); } catch { /* the offer simply returns next time */ }
}

/** Offered when the agent is stuck. Owners and admins decide; the sharing level does not change. */
export function AiOffer({ onEnabled }: { onEnabled: () => void }) {
  const queryClient = useQueryClient();
  const [hidden, setHidden] = useState(wasDismissed);
  const { data } = useQuery({ queryKey: ["ai-settings", "offer"], queryFn: aiApi.settings });
  const enable = useMutation({
    mutationFn: (current: AISettingsValue) => aiApi.saveSettings({
      enabled: true, sharing: current.sharing, tasks: { ...current.tasks, import_plan: true },
      aggregate_context: current.aggregate_context, product_names: current.product_names,
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ai-settings"] });
      setHidden(true);
      onEnabled();
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not turn on AI help.")),
  });
  if (hidden || !data || !data.can_manage || !data.configured || data.enabled || data.choice_made || data.sharing === "disabled") return null;
  return <section aria-label="AI help" className="space-y-2 rounded-xl border border-line-strong bg-surface p-3 text-xs">
    <p className="flex items-center gap-1 t-card"><Sparkles size={14} aria-hidden="true" />Want help with the columns we're unsure about?</p>
    <p className="text-content-muted">AI can suggest what they mean. It would see {SHARED[data.sharing]}. We'll read your files again, and you still confirm every number column.</p>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" loading={enable.isPending} onClick={() => enable.mutate(data)}>Turn on AI help</Button>
      <Button size="sm" variant="ghost" onClick={() => { rememberDismissal(); setHidden(true); }}>Not now</Button>
    </div>
  </section>;
}
```

- [ ] **Step 5: Show it in `SmartImport`**

In `SmartImport.tsx`, import `AiOffer`. Keep the list of files so they can be read again:

```tsx
  const planned = useRef<File[]>([]);
```

At the top of `plan`, after the length checks:

```tsx
    planned.current = list;
```

Inside the `try`, rename the existing local `planned` constant to `toPlan`, in all three places it is used, so that it does not shadow the ref.

Work out whether the agent is stuck, above `onDrop`:

```tsx
  const stuck = cards.some((c) => c.evaluation.report.questions.some((q) => q.kind === "column_meaning"));
```

Render it above the cards. It is not offered once something has been imported, because reading the files again would clear those cards:

```tsx
    {stuck && importedCount === 0 && <AiOffer onEnabled={() => void plan(planned.current)} />}
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/components/integrations && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api/ai.ts frontend/src/components/integrations/AiOffer.tsx frontend/src/components/integrations/AiOffer.test.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
git commit -m "feat(import): offer AI at the moment the agent gets stuck

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/ai.ts frontend/src/components/integrations/AiOffer.tsx frontend/src/components/integrations/AiOffer.test.tsx frontend/src/components/integrations/SmartImport.tsx frontend/src/components/integrations/SmartImport.test.tsx
```

---

### Task 5: Verify the whole feature

**Files:** none.

- [ ] **Step 1: Run the full backend suite**

Run: `uv run pytest`
Expected: PASS. Any failure in an area this project did not touch must be compared against the Plan 1 Task 1 starting state, and reported either way.

- [ ] **Step 2: Run the full frontend checks**

Run: `npm run typecheck && npm run lint && npm test`
Expected: PASS.

- [ ] **Step 3: Check the pass mark**

Run: `uv run pytest tests/test_messy_exports.py -v`
Expected: PASS: zero number columns mapped wrongly, and an average of 2 questions or fewer per file. Report the actual average.

- [ ] **Step 4: Walk the whole experience with AI off**

Use the Browser pane with the isolated launcher pattern, not the main dev database. Sign in as an owner. Upload, from each of the five entry points: a CSV, an `.xlsx`, an `.xls`, an HTML table saved as `.xls`, and a UTF-16 CSV. Answer a question, skip a question, run a fix, import, and confirm the Next steps panel reflects the new data. Upload the same file again and confirm that no questions appear. Sign in as a viewer and confirm the report shows but Import stays disabled.

- [ ] **Step 5: Walk it with AI on**

If an AI key is available, accept the offer and confirm that the file is read again and that number columns are still asked, not filled. If no key is available, say this check did not run. Do not claim it passed.

- [ ] **Step 6: Reconcile a real export locally**

If the Sai Balaji exports are on this machine, confirm they still reconcile to 38,419 stock units and 28,923 net period units. Do not copy them into the repo. If they are not available, say so.

- [ ] **Step 7: Request a code review**

Invoke `superpowers:requesting-code-review` for the branch, then `superpowers:verification-before-completion`. Fix what the review confirms.

- [ ] **Step 8: Decide how the branch lands**

Invoke `superpowers:finishing-a-development-branch`. Do not push or merge without the user's approval.

- [ ] **Step 9: Report**

State what ran and what it said, with a screenshot of a report card, the measured question average, and every check that was skipped and why.
