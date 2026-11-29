# Industry scope, Team tab, Billing page (sub-project D) — Implementation Plan

> **For agentic workers:** if you can invoke skills, use `superpowers:executing-plans`
> (inline). Otherwise follow AGENTS.md §3 by hand and say so. Checkbox steps; every task is
> test-first. Start only after sub-project C is complete.

**Goal:** Each workspace sees only its own industry's features, owners can manage their team from
Settings without losing invite links, the Billing page's meters say only what is measured, and
the ₹500 test payment box is gone.

**Architecture:** Small backend changes (industry-scoped webhook events, a members endpoint, the
metering path fix, live gauges with a `measured` flag, production-gated one-off orders), then
the frontend: industry-aware lists and copy, a shared invite-link notice, the Team tab, and the
Billing page.

**Tech stack:** FastAPI, pytest + testcontainers; React + TypeScript, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-industry-scope-team-billing-design.md`.

## Global Constraints

- Worktree `C:\Users\admin\Desktop\Prisma\.claude\worktrees\fashion-journey`, branch
  `feat/fashion-client-journey`; never push; pathspec commits only (`git add -- <new>`, then
  `git commit -m "..." -- <paths>`); messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No RLS bypass; icons only from `@/components/ui/icons`; fail honestly; copy is exact.
- D-D1 pharma-only features; D-D3 only measured meters show numbers; D-D4 no test payment box;
  D-D5 the `_FREE_PATHS` fix is minimal (the admin-console branch has its own; keep one at merge).
- Backend `cd backend && uv run pytest <path> -q`; frontend `cd frontend && npx vitest run <path>`.

---

### Task 1: Webhook events follow the workspace's industry

**Files:** Modify `backend/app/models/webhook.py`, `backend/app/routers/webhooks.py`;
Test `backend/tests/test_webhook_industry_events.py` (new).

**Interfaces:** Produces `events_for_industry(industry: str | None) -> set[str]`.

- [ ] **Step 1: Write the failing tests**

```python
"""Pharma batch events exist only for pharma workspaces (spec D-D1)."""

from __future__ import annotations

import pytest

from app.models.webhook import events_for_industry

pytestmark = pytest.mark.asyncio


def test_only_pharma_sees_batch_events() -> None:
    assert "pharma_batch.released" in events_for_industry("pharma")
    assert not {e for e in events_for_industry("fashion") if e.startswith("pharma_batch.")}
    assert "forecast.run.completed" in events_for_industry("fashion")


async def test_a_fashion_workspace_cannot_subscribe_to_batch_events(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    r = await client.post(
        "/api/v1/webhooks/endpoints",
        json={"url": "https://hooks.example.com/a", "enabled_events": ["pharma_batch.released"]},
        headers=headers,
    )
    assert r.status_code == 422
    assert "Not available for this workspace" in r.text


async def test_a_pharma_workspace_can(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("pharma")
    r = await client.post(
        "/api/v1/webhooks/endpoints",
        json={"url": "https://hooks.example.com/b", "enabled_events": ["pharma_batch.released"]},
        headers=headers,
    )
    assert r.status_code == 201, r.text


async def test_updating_follows_the_same_rule(client, signed_in_workspace) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    created = await client.post(
        "/api/v1/webhooks/endpoints",
        json={"url": "https://hooks.example.com/c", "enabled_events": ["forecast.run.completed"]},
        headers=headers,
    )
    r = await client.patch(
        f"/api/v1/webhooks/endpoints/{created.json()['id']}",
        json={"enabled_events": ["pharma_batch.recalled"]},
        headers=headers,
    )
    assert r.status_code == 422
```

- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_webhook_industry_events.py -q` —
  expect ImportError for `events_for_industry`.

- [ ] **Step 3: Implement.** In `backend/app/models/webhook.py` after the enum:

```python
_PHARMA_ONLY = {WebhookEventType.pharma_batch_released.value, WebhookEventType.pharma_batch_recalled.value}


def events_for_industry(industry: str | None) -> set[str]:
    """Event types a workspace of this industry can subscribe to."""
    every = {e.value for e in WebhookEventType}
    return every if industry == "pharma" else every - _PHARMA_ONLY
```

In `backend/app/routers/webhooks.py`: import `events_for_industry`; keep the body validators
(unknown names still 422). Add:

```python
def _require_industry_events(request: Request, events: list[str]) -> None:
    allowed = events_for_industry(getattr(request.state, "industry_code", None))
    blocked = sorted(set(events) - allowed)
    if blocked:
        raise ValidationError(f"Not available for this workspace: {blocked}")
```

Call `_require_industry_events(request, body.enabled_events)` after `_require_admin` in
`create_endpoint`, and in `update_endpoint` inside the existing `if body.enabled_events is not
None:` block. Check that `ValidationError` from `app.core.exceptions` answers 422 (it does for
the existing unknown-event branch); if it answers 400, assert 400 in the tests instead and say so.

- [ ] **Step 4: Run** the new tests and `tests/test_webhooks*.py` — all pass.
- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_webhook_industry_events.py
git commit -m "fix(webhooks): pharma batch events only for pharma workspaces

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/models/webhook.py backend/app/routers/webhooks.py backend/tests/test_webhook_industry_events.py
```

---

### Task 2: A members list for the Team tab

**Files:** Modify `backend/app/schemas/invite.py`, `backend/app/routers/invites.py`;
Test `backend/tests/test_team_members.py` (new).

**Interfaces:** Produces `GET /api/v1/invites/members` → `{"members": [{id, full_name, email,
role, is_active, last_login_at}]}`.

- [ ] **Step 1: Write the failing tests**

```python
"""Settings → Team lists the workspace's people, and only its own (spec D-D2)."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.asyncio


async def test_members_lists_this_workspace_only(client, signed_in_workspace) -> None:
    tenant_a, headers_a = await signed_in_workspace("fashion")
    _tenant_b, _headers_b = await signed_in_workspace("fashion")

    r = await client.get("/api/v1/invites/members", headers=headers_a)
    assert r.status_code == 200, r.text
    members = r.json()["members"]
    assert len(members) == 1
    assert members[0]["role"] == "admin"
    assert members[0]["email"].endswith("@test.com")
    assert set(members[0]) == {"id", "full_name", "email", "role", "is_active", "last_login_at"}
```

- [ ] **Step 2: Run** — expect 404/405 (route missing; `/invites/{invite_id}` may also answer 405).
- [ ] **Step 3: Implement.** In `backend/app/schemas/invite.py`:

```python
class MemberOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    full_name: str | None
    email: str
    role: str
    is_active: bool
    last_login_at: datetime | None


class MemberList(BaseModel):
    members: list[MemberOut]
```

In `backend/app/routers/invites.py`, **before** any `/{invite_id}` route, add:

```python
@router.get("/members", response_model=MemberList)
async def list_members(request: Request, tenant_id: TenantId) -> MemberList:
    """Everyone in this workspace. RLS scopes it; no password data leaves."""
    async with request.app.state.db.session(str(tenant_id)) as session:
        rows = (
            await session.scalars(
                select(User).where(User.tenant_id == tenant_id).order_by(User.is_active.desc(), User.full_name)
            )
        ).all()
        return MemberList(members=[
            MemberOut(id=u.id, full_name=u.full_name, email=u.email, role=u.role.value,
                      is_active=u.is_active, last_login_at=u.last_login_at)
            for u in rows
        ])
```

(import `User` from `app.models.tenant` and the two schemas).

- [ ] **Step 4: Run** the new test and `tests/test_invites*.py tests/test_accept_invite.py` — pass.
- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_team_members.py
git commit -m "feat(team): list the workspace's members

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/schemas/invite.py backend/app/routers/invites.py backend/tests/test_team_members.py
```

---

### Task 3: API requests are metered again

**Files:** Modify `backend/app/middleware/usage_metering.py`; Test `backend/tests/test_usage_metering_paths.py` (new).

**Interfaces:** Produces `is_free_path(path: str) -> bool` in that module.

- [ ] **Step 1: Write the failing test**

```python
"""`/` was matched as a prefix, so every request was free and none was metered (spec D §4)."""

from app.middleware.usage_metering import is_free_path


def test_only_the_root_itself_is_free() -> None:
    assert is_free_path("/") is True
    assert is_free_path("/api/v1/products") is False
    assert is_free_path("/api/v1/billing/usage") is False


def test_operational_paths_stay_free() -> None:
    for path in ("/health", "/health/detailed", "/metrics", "/docs", "/redoc", "/openapi.json", "/ws/events"):
        assert is_free_path(path) is True, path
```

- [ ] **Step 2: Run** — ImportError for `is_free_path`.
- [ ] **Step 3: Implement.** Replace `_FREE_PATHS` and the two checks in `dispatch` with:

```python
# Exact: the root. Prefix: operational and docs paths. `/` used to sit in the
# prefix list, which made every path free and recorded no api_request events.
_FREE_EXACT = frozenset({"/"})
_FREE_PREFIXES = ("/health", "/metrics", "/docs", "/redoc", "/openapi.json", "/ws")


def is_free_path(path: str) -> bool:
    return path in _FREE_EXACT or path.startswith(_FREE_PREFIXES)
```

and in `dispatch`: `if tenant_id is None or is_free_path(request.url.path): return response`.

- [ ] **Step 4: Run** the test and `tests/test_usage*.py tests/test_billing.py` — pass.
- [ ] **Step 5: Commit** (message notes D-D5: the admin-console branch fixes the same line).

```bash
git add -- backend/tests/test_usage_metering_paths.py
git commit -m "fix(usage): meter API requests; only the root path itself is free

The admin-console branch (M1) fixes the same line; keep one fix when merging.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/middleware/usage_metering.py backend/tests/test_usage_metering_paths.py
```

---

### Task 4: Usage shows live seat and SKU counts, and says what is not measured

**Files:** Modify `backend/app/routers/billing.py` (`get_usage`); Test `backend/tests/test_usage_report.py` (new).

**Interfaces:** Each meter in `GET /billing/usage` → `{used: float | None, limit: float | None,
pct: float, measured: bool}`.

- [ ] **Step 1: Write the failing test**

```python
"""Billing meters: live gauges, counted events, and an honest 'not measured' (spec D-D3)."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.asyncio


async def test_seats_and_skus_are_counted_live(client, signed_in_workspace, db_session) -> None:
    tenant, headers = await signed_in_workspace("fashion")
    pid = uuid.uuid4()
    await db_session.execute(
        text("INSERT INTO products (id, tenant_id, industry, name, category) VALUES (:p, :t, 'fashion', 'Kurta', 'Kurtas')"),
        {"p": pid, "t": tenant},
    )
    for n in range(3):
        await db_session.execute(
            text("INSERT INTO skus (id, tenant_id, product_id, industry, sku_code, is_active) VALUES (:s, :t, :p, 'fashion', :c, :a)"),
            {"s": uuid.uuid4(), "t": tenant, "p": pid, "c": f"K-{n}", "a": n < 2},
        )
    await db_session.commit()

    meters = (await client.get("/api/v1/billing/usage", headers=headers)).json()["meters"]
    assert (meters["active_sku"]["used"], meters["active_sku"]["measured"]) == (2, True)
    assert (meters["user_seat"]["used"], meters["user_seat"]["measured"]) == (1, True)
    for meter in ("forecast_row", "training_minute", "signal_ingest"):
        assert meters[meter] == {"used": None, "limit": meters[meter]["limit"], "pct": 0.0, "measured": False}
    assert meters["api_request"]["measured"] is True
```

- [ ] **Step 2: Run** — FAIL (`measured` missing; `active_sku` used 0).
- [ ] **Step 3: Implement.** In `get_usage`, replace the `for meter in MeterKind:` loop with:

```python
        # Gauges are counted now; event meters are summed; three meters have no
        # recorder anywhere yet and must not read as zero (spec D-D3).
        not_measured = {MeterKind.forecast_row, MeterKind.training_minute, MeterKind.signal_ingest}
        industry = await session.scalar(select(Tenant.industry).where(Tenant.id == tenant_id))
        gauges = {
            MeterKind.active_sku: await session.scalar(
                select(func.count()).select_from(Sku).where(
                    Sku.tenant_id == tenant_id, Sku.industry == industry, Sku.is_active.is_(True)
                )
            ),
            MeterKind.user_seat: await session.scalar(
                select(func.count()).select_from(User).where(User.tenant_id == tenant_id, User.is_active.is_(True))
            ),
        }
        for meter in MeterKind:
            limit = float(quotas.get(meter.value, float("inf")))
            shown_limit = limit if limit != float("inf") else None
            if meter in not_measured:
                out["meters"][meter.value] = {"used": None, "limit": shown_limit, "pct": 0.0, "measured": False}
                continue
            if meter in gauges:
                used = float(gauges[meter] or 0)
            else:
                used = float(await usage.current_period_usage(session, tenant_id=tenant_id, meter=meter))
            out["meters"][meter.value] = {
                "used": used,
                "limit": shown_limit,
                "pct": (used / limit) if limit and limit != float("inf") else 0.0,
                "measured": True,
            }
```

Imports: `func` from sqlalchemy, `Sku` from `app.models.product`, `Tenant, User` from
`app.models.tenant`.

- [ ] **Step 4: Run** the test and `tests/test_billing.py tests/test_free_trial.py` — pass.
- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_usage_report.py
git commit -m "fix(billing): live seat and SKU counts; unmeasured meters say so

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/billing.py backend/tests/test_usage_report.py
```

---

### Task 5: One-off order endpoints are closed in production

**Files:** Modify `backend/app/routers/billing.py` (`create_order`, `verify_payment`);
Test `backend/tests/test_one_off_orders.py` (new).

- [ ] **Step 1: Write the failing tests**

```python
"""The ₹500 test checkout charged real money for nothing (spec D-D4)."""

from __future__ import annotations

import pytest

from app.config import get_settings

pytestmark = pytest.mark.asyncio


async def test_orders_are_not_offered_in_production(client, signed_in_workspace, monkeypatch) -> None:
    _tenant, headers = await signed_in_workspace("fashion")
    settings = get_settings()
    monkeypatch.setattr(type(settings), "is_production", property(lambda self: True))
    for path in ("/api/v1/billing/create-order", "/api/create-order"):
        r = await client.post(path, json={"amount": 50000}, headers=headers)
        assert r.status_code == 404, path


async def test_a_viewer_cannot_create_an_order(client, db_session, make_tenant) -> None:
    # Reuse the viewer helper from tests/test_free_trial.py.
    from tests.test_free_trial import _member

    tenant = await make_tenant()
    headers = await _member(client, db_session, tenant, "viewer")
    r = await client.post("/api/v1/billing/create-order", json={"amount": 50000}, headers=headers)
    assert r.status_code == 403
```

If `is_production` is a field rather than a property on `Settings`, patch it with
`monkeypatch.setattr(settings, "is_production", True)` (or the env var it derives from) and keep
the assertion. If `tests` is not importable as a package, copy `_member` into this file instead.

- [ ] **Step 2: Run** — FAIL (503/200 instead of 404; viewer not refused).
- [ ] **Step 3: Implement.** Add `_rbac: None = require_admin_db` to both handlers' parameters,
  and as their first statement:

```python
    if settings.is_production:
        # One-off orders backed the ₹500 test box, which took money for nothing.
        raise HTTPException(status_code=404, detail="Not found")
```

- [ ] **Step 4: Run** the new tests and `tests/test_viewer_read_only.py tests/test_billing.py` — pass.
- [ ] **Step 5: Commit**

```bash
git add -- backend/tests/test_one_off_orders.py
git commit -m "fix(billing): one-off order endpoints closed in production, admin-only elsewhere

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- backend/app/routers/billing.py backend/tests/test_one_off_orders.py
```

---

### Task 6: Industry-aware webhook list, notifications and Focus Profile copy

**Files:** Modify `frontend/src/api/webhooks.ts`, `frontend/src/pages/Webhooks.tsx`,
`frontend/src/pages/Settings.tsx` (Notifications tab), `frontend/src/components/settings/FocusProfileCard.tsx`;
Test `frontend/src/pages/industryScope.test.tsx` (new).

**Interfaces:** Produces `eventTypesFor(industry: IndustryCode): readonly WebhookEventType[]`
and `FOCUS_EXAMPLES: Record<IndustryCode, string>` (exported from `FocusProfileCard.tsx`).

- [ ] **Step 1: Write the failing test**

```tsx
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { eventTypesFor } from "@/api/webhooks";
import { FOCUS_EXAMPLES } from "@/components/settings/FocusProfileCard";

it("offers pharma batch events only to pharma", () => {
  expect(eventTypesFor("fashion").some((e) => e.startsWith("pharma_batch."))).toBe(false);
  expect(eventTypesFor("pharma")).toContain("pharma_batch.released");
});

it("gives each industry its own focus examples", () => {
  expect(FOCUS_EXAMPLES.fashion).toBe("kurta, linen, festive wear");
  expect(FOCUS_EXAMPLES.agrocenter).toBe("rice, paddy, fertilizer");
  const source = readFileSync("src/components/settings/FocusProfileCard.tsx", "utf8");
  expect(source).not.toContain("A rice mill might track");
});

it("shows batch expiry warnings only to pharma", () => {
  const source = readFileSync("src/pages/Settings.tsx", "utf8");
  expect(source).toMatch(/industry === "pharma"[\s\S]{0,200}Batch expiry warnings/);
});
```

- [ ] **Step 2: Run** `cd frontend && npx vitest run src/pages/industryScope.test.tsx` — FAIL (missing exports).
- [ ] **Step 3: Implement.**
  - `api/webhooks.ts`: add
    ```ts
    export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];
    /** Event types this workspace's industry can subscribe to (mirrors events_for_industry). */
    export const eventTypesFor = (industry: IndustryCode): readonly WebhookEventType[] =>
      industry === "pharma" ? WEBHOOK_EVENT_TYPES : WEBHOOK_EVENT_TYPES.filter((e) => !e.startsWith("pharma_batch."));
    ```
    (import `IndustryCode` from `@/types/api`).
  - `Webhooks.tsx`: `const industry = useWorkspaceIndustry();` (import from
    `@/hooks/useWorkspaceIndustry`), `const events = eventTypesFor(industry);`, use `events` in
    `selectAll` and in the checkbox `map`.
  - `Settings.tsx` `NotificationsTab`: `const industry = useWorkspaceIndustry();` and wrap the
    batch-expiry `Toggle` in `{industry === "pharma" && ( ... )}`.
  - `FocusProfileCard.tsx`: export
    ```ts
    export const FOCUS_EXAMPLES: Record<IndustryCode, string> = {
      fashion: "kurta, linen, festive wear",
      electronics: "smartphone, earbuds, chargers",
      pharma: "paracetamol, insulin, antibiotics",
      agrocenter: "rice, paddy, fertilizer",
      hardware: "drill, PVC pipe, cement",
    };
    ```
    set the Card description to
    `` `Scope forecasts and trend signals to what your business sells. For example, ${FOCUS_EXAMPLES[activeIndustry]}.` ``
    and both TagInput placeholders to `` `e.g. ${FOCUS_EXAMPLES[activeIndustry]} — Enter to add` ``
    (use the variable that holds the workspace industry in that component).
- [ ] **Step 4: Run** the test, `src/pages/Webhooks*.test.tsx`, `npm run typecheck` — pass.
- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/pages/industryScope.test.tsx
git commit -m "fix(industry): pharma-only events and warnings, industry-specific focus examples

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/webhooks.ts frontend/src/pages/Webhooks.tsx frontend/src/pages/Settings.tsx frontend/src/components/settings/FocusProfileCard.tsx frontend/src/pages/industryScope.test.tsx
```

---

### Task 7: An invite link that cannot be lost

**Files:** Create `frontend/src/components/team/InviteLinkNotice.tsx` (+ `.test.tsx`);
Modify `frontend/src/pages/onboarding/StepTeam.tsx`.

**Interfaces:** Produces `<InviteLinkNotice url={string} email={string} />`.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { InviteLinkNotice } from "./InviteLinkNotice";

const URL = "http://localhost:5180/accept-invite?token=abc123abc123abc123";

it("shows the one-time link and copies it", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  render(<InviteLinkNotice url={URL} email="jane@atelier.example.com" />);
  expect(screen.getByRole("textbox", { name: "Invite link" })).toHaveValue(URL);
  expect(screen.getByText("This link is shown once. Send it to jane@atelier.example.com.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
  expect(writeText).toHaveBeenCalledWith(URL);
  expect(await screen.findByRole("status")).toHaveTextContent("Copied");
});

it("says so when copying fails", async () => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  render(<InviteLinkNotice url={URL} email="jane@atelier.example.com" />);
  await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Copy failed — select the link and copy it.");
});
```

- [ ] **Step 2: Run** — cannot resolve module.
- [ ] **Step 3: Implement** `InviteLinkNotice.tsx`:

```tsx
import { useState } from "react";
import { Copy } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";

/** The invite token is shown once; keep it on screen until the person has it. */
export function InviteLinkNotice({ url, email }: { url: string; email: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-accent/30 bg-accent-soft p-3">
      <label className="block">
        <span className="t-label mb-1 block">Invite link</span>
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-content" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" icon={<Copy size={13} aria-hidden="true" />} onClick={() => void copy()}>Copy link</Button>
        <span role="status" className="text-xs text-content-muted">
          {state === "copied" ? "Copied" : state === "failed" ? "Copy failed — select the link and copy it." : ""}
        </span>
      </div>
      <p className="text-xs text-content-subtle">This link is shown once. Send it to {email}.</p>
    </div>
  );
}
```

If `Copy` is not exported by `@/components/ui/icons`, add it there following that module's
pattern (see `frontend/DESIGN.md`) rather than importing from lucide directly.

In `StepTeam.tsx`: add `const [lastInvite, setLastInvite] = useState<{ url: string; email: string } | null>(null);`,
replace the clipboard lines in `onSuccess` with
`setLastInvite({ url: \`${window.location.origin}${inv.invite_url}\`, email: inv.email }); toast.success("Invite created");`,
and render `{lastInvite && <InviteLinkNotice url={lastInvite.url} email={lastInvite.email} />}`
below the invite form.

- [ ] **Step 4: Run** the test and `npm run typecheck` — pass.
- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/team/InviteLinkNotice.tsx frontend/src/components/team/InviteLinkNotice.test.tsx
git commit -m "fix(invites): show the one-time invite link with a copy button

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/components/team/InviteLinkNotice.tsx frontend/src/components/team/InviteLinkNotice.test.tsx frontend/src/pages/onboarding/StepTeam.tsx frontend/src/components/ui/icons.tsx
```

(drop `icons.tsx` from the pathspec if it did not change).

---

### Task 8: The Team tab

**Files:** Modify `frontend/src/api/onboarding.ts` (`invitesApi.members`), `frontend/src/types/api.ts`
(`Member`); Create `frontend/src/components/team/TeamPanel.tsx` (+ `.test.tsx`); Modify
`frontend/src/pages/Settings.tsx`.

**Interfaces:** `invitesApi.members(): Promise<{ members: Member[] }>`;
`Member { id; full_name: string | null; email; role: UserRole; is_active; last_login_at: string | null }`.

- [ ] **Step 1: Write the failing test** `TeamPanel.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), members: vi.fn(), create: vi.fn(), revoke: vi.fn() }));
vi.mock("@/api/onboarding", () => ({ invitesApi: api }));
import { TeamPanel } from "./TeamPanel";
import { useAuthStore } from "@/stores/auth";

const renderPanel = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TeamPanel /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ role: "owner" });
  api.list.mockResolvedValue({ invites: [{ id: "i1", email: "pending@atelier.example.com", role: "viewer", status: "pending", invited_by: null, expires_at: "2026-12-05T00:00:00Z", created_at: "2026-11-28T00:00:00Z" }], seats_used: 2, seats_total: 5 });
  api.members.mockResolvedValue({ members: [{ id: "u1", full_name: "Priya Shah", email: "priya@atelier.example.com", role: "owner", is_active: true, last_login_at: null }] });
  api.create.mockResolvedValue({ id: "i2", email: "jane@atelier.example.com", role: "analyst", status: "pending", invited_by: "u1", expires_at: "2026-12-06T00:00:00Z", created_at: "2026-11-29T00:00:00Z", invite_url: "/accept-invite?token=tok" });
});

it("shows seats, members and pending invites", async () => {
  renderPanel();
  expect(await screen.findByText("2 of 5 seats used")).toBeInTheDocument();
  expect(screen.getByText("Priya Shah")).toBeInTheDocument();
  expect(screen.getByText("pending@atelier.example.com")).toBeInTheDocument();
});

it("invites someone and keeps the link on screen", async () => {
  const user = userEvent.setup();
  renderPanel();
  await user.type(await screen.findByLabelText("Email"), "jane@atelier.example.com");
  await user.click(screen.getByRole("button", { name: "Send invite" }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith("jane@atelier.example.com", "analyst"));
  expect(await screen.findByRole("textbox", { name: "Invite link" })).toHaveValue(`${window.location.origin}/accept-invite?token=tok`);
});

it("lets a viewer look but not invite or revoke", async () => {
  useAuthStore.setState({ role: "viewer" });
  renderPanel();
  await screen.findByText("Priya Shah");
  expect(screen.queryByRole("button", { name: "Send invite" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /revoke/i })).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run** — cannot resolve `./TeamPanel`.
- [ ] **Step 3: Implement.**
  - `types/api.ts`: add `export interface Member { id: string; full_name: string | null; email: string; role: UserRole; is_active: boolean; last_login_at: string | null }`.
  - `api/onboarding.ts` `invitesApi`: add `members: () => apiClient.get<{ members: Member[] }>("/invites/members").then((r) => r.data),`.
  - Create `frontend/src/components/team/TeamPanel.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { Trash2, UserPlus } from "@/components/ui/icons";
import { invitesApi } from "@/api/onboarding";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useAuthStore } from "@/stores/auth";
import type { InviteRole } from "@/types/api";
import { getErrorMessage } from "@/utils/errors";
import { InviteLinkNotice } from "./InviteLinkNotice";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", analyst: "Analyst", viewer: "Viewer", api_service: "Service account" };
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Settings → Team: who is in the workspace, who is invited, and a way to invite more. */
export function TeamPanel() {
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.role);
  const canManage = role === "owner" || role === "admin";
  const invites = useQuery({ queryKey: ["invites"], queryFn: invitesApi.list });
  const members = useQuery({ queryKey: ["team", "members"], queryFn: invitesApi.members });
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("analyst");
  const [lastInvite, setLastInvite] = useState<{ url: string; email: string } | null>(null);

  const create = useMutation({
    mutationFn: () => invitesApi.create(email.trim(), inviteRole),
    onSuccess: (inv) => {
      setEmail("");
      setLastInvite({ url: `${window.location.origin}${inv.invite_url}`, email: inv.email });
      void qc.invalidateQueries({ queryKey: ["invites"] });
      toast.success("Invite created");
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Could not create the invite")),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => invitesApi.revoke(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["invites"] }),
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Could not revoke the invite")),
  });

  if (invites.isError || members.isError) {
    return (
      <Card title="Team">
        <p role="alert" className="text-sm text-content-muted">Couldn't load the team.</p>
        <Button size="sm" variant="secondary" className="mt-3" onClick={() => { void invites.refetch(); void members.refetch(); }}>Retry</Button>
      </Card>
    );
  }
  if (!invites.data || !members.data) return <Card title="Team"><p className="text-sm text-content-subtle">Loading…</p></Card>;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim()) create.mutate();
  };

  return (
    <div className="space-y-6">
      <Card title="Team" description={`${invites.data.seats_used} of ${invites.data.seats_total} seats used`}>
        <ul className="divide-y divide-line">
          {members.data.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div>
                <p className="font-medium text-content">{m.full_name || m.email}</p>
                <p className="text-xs text-content-subtle">{m.email}</p>
              </div>
              <div className="text-right text-xs text-content-muted">
                <p>{ROLE_LABEL[m.role] ?? m.role}{m.is_active ? "" : " · inactive"}</p>
                <p>{m.last_login_at ? `Last signed in ${day(m.last_login_at)}` : "Never signed in"}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Invitations">
        {canManage && (
          <form onSubmit={onSubmit} className="mb-4 grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
            <Input id="team-invite-email" label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Select label="Role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as InviteRole)}>
              <option value="admin">Admin</option>
              <option value="analyst">Analyst</option>
              <option value="viewer">Viewer</option>
            </Select>
            <Button type="submit" icon={<UserPlus size={14} aria-hidden="true" />} loading={create.isPending}>Send invite</Button>
          </form>
        )}
        {lastInvite && <div className="mb-4"><InviteLinkNotice url={lastInvite.url} email={lastInvite.email} /></div>}
        {invites.data.invites.length === 0 ? (
          <p className="text-sm text-content-subtle">No pending invitations.</p>
        ) : (
          <ul className="divide-y divide-line">
            {invites.data.invites.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-content">{inv.email}</p>
                  <p className="text-xs text-content-subtle">{ROLE_LABEL[inv.role] ?? inv.role} · expires {day(inv.expires_at)}</p>
                </div>
                {canManage && (
                  <Button size="sm" variant="ghost" icon={<Trash2 size={13} aria-hidden="true" />} loading={revoke.isPending && revoke.variables === inv.id} onClick={() => revoke.mutate(inv.id)} aria-label={`Revoke invite for ${inv.email}`}>
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
```

    If `Card` does not accept `description`, put the seats line in a `<p>` at the top of the card body.
  - `Settings.tsx`: add `"team"` to `Tab`, `{ id: "team", label: "Team", icon: <Users size={15} /> }`
    after Workspace in `TABS`, and `team: <TeamPanel />` in `PANELS` (import `Users`).
- [ ] **Step 4: Run** the test, `src/pages/Settings*.test.tsx`, typecheck, lint — pass.
- [ ] **Step 5: Commit**

```bash
git add -- frontend/src/components/team/TeamPanel.tsx frontend/src/components/team/TeamPanel.test.tsx
git commit -m "feat(settings): Team tab with members, seats, invites and the invite link

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/types/api.ts frontend/src/api/onboarding.ts frontend/src/components/team/TeamPanel.tsx frontend/src/components/team/TeamPanel.test.tsx frontend/src/pages/Settings.tsx
```

---

### Task 9: Billing page — honest meters, no test payment box

**Files:** Modify `frontend/src/api/billing.ts` (meter type; remove `createOrder`/`verifyPayment`),
`frontend/src/pages/Billing.tsx`; Delete `frontend/src/components/billing/RazorpayCheckoutButton.tsx`
(and its test if one exists); Test `frontend/src/pages/Billing.test.tsx`.

- [ ] **Step 1: Write the failing tests** — append to `Billing.test.tsx`:

```tsx
it("says a meter is not measured instead of showing zero", async () => {
  api.usage.mockResolvedValue({ period_start: null, period_end: null, meters: {
    forecast_row: { used: null, limit: 250000, pct: 0, measured: false },
    user_seat: { used: 2, limit: 5, pct: 0.4, measured: true },
  } });
  renderPage();
  expect(await screen.findByText("Not measured yet")).toBeInTheDocument();
  expect(screen.getByText("of 5")).toBeInTheDocument();
});

it("has no test payment box", () => {
  expect(source).not.toMatch(/Standard Web Checkout|Test Standard Checkout|RazorpayCheckoutButton/);
});
```

Remove the `vi.mock("@/components/billing/RazorpayCheckoutButton", ...)` line from the test file.

- [ ] **Step 2: Run** — FAIL (shows "0"; source still has the box).
- [ ] **Step 3: Implement.**
  - `api/billing.ts`: meters become `Record<string, { used: number | null; limit: number | null; pct: number; measured: boolean }>`;
    delete `createOrder` and `verifyPayment`.
  - `Billing.tsx`: delete the "Standard Web Checkout" `Card` and the `RazorpayCheckoutButton`
    import; in the usage tiles use
    `value={m.measured && m.used !== null ? fmtNumber(m.used) : "—"}` and
    `hint={!m.measured ? "Not measured yet" : m.limit == null ? "No limit" : (…existing bar…)}`.
  - Delete `components/billing/RazorpayCheckoutButton.tsx` with `git rm -- <path>`.
- [ ] **Step 4: Run** `npx vitest run src/pages/Billing.test.tsx`, typecheck, lint — pass.
- [ ] **Step 5: Commit**

```bash
git rm -q -- frontend/src/components/billing/RazorpayCheckoutButton.tsx
git commit -m "fix(billing): meters say when they are not measured; remove the ₹500 test box

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- frontend/src/api/billing.ts frontend/src/pages/Billing.tsx frontend/src/pages/Billing.test.tsx frontend/src/components/billing/RazorpayCheckoutButton.tsx
```

---

### Task 10: Verification and live QA

- [ ] Full checks: `npm run typecheck && npm run lint && npm test` (frontend, background) and
  `uv run pytest -q` (backend, background); report real totals.
- [ ] Diff review against the spec; every section has a passing test.
- [ ] Live QA on `sanket_fashion_qa` (stack as in B Task 17 Step 2): fashion workspace's
  Webhooks page has no pharma events and Notifications has no batch-expiry toggle; Focus Profile
  shows the fashion examples; Settings → Team lists members, seats and invites; creating an
  invite shows the link with Copy; Step 4 does the same; Billing shows live seats and SKUs,
  "Not measured yet" for the three unmeasured meters, an API-request count that grows after a
  few page loads, and no test payment box. Screenshots and README in
  `docs/audit/2026-11-28-industry-scope-team-billing/`; commit them by pathspec.
