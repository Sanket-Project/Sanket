# Live QA — UI polish (sub-project F)

**Date:** 2026-11-30 · **Branch:** `feat/fashion-client-journey` · **Spec:**
`docs/superpowers/specs/2026-11-28-ui-polish-design.md` · **Plan:** `docs/superpowers/plans/2026-11-28-ui-polish.md`

**Stack:** the worktree's own `scripts/start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180`.
`/health` reported `d6a7fbc-dirty` (this branch's HEAD); `pg_stat_activity` showed only
`sanket_fashion_qa` (migration 0048). Workspace `atelier-kora-qa` (synthetic), signed in as its
owner in the in-app Browser pane (gstack `/browse` is not installed). F3 was captured from the
isolated review harness (`e2e/review.html?screen=OnboardingData`) in a separate Playwright
browser, because that workspace has finished onboarding.

| # | Item | Cause | Fix | Evidence |
|---|---|---|---|---|
| F1 | Green "Live" pill with no store | Pill followed the WebSocket only | "Not connected" / "Live" / "Checking every 30 s" from the store connection plus the socket | `01-live-sales-not-connected.jpg`, `LiveSales.test.tsx` |
| F2 | AI off read as an outage | `state: "disabled"` fell into the generic unavailable line | Says AI summaries are turned off and links to Settings → Workspace | `02-ai-summary-turned-off.jpg` (workspace AI is off, so no provider was called), `AISummary.test.tsx` |
| F3 | Connector question had no submit | One generic "Generate AI summary" button served both | "Summarize my upload" plus a question form with its own Ask; the answer runs once, also under StrictMode | `03-onboarding-helper-harness.png`, `OnboardingHelper.test.tsx` |
| F4 | "Native fallback" while Chronos serves | Copy for "no trained version" | "Chronos zero-shot (no trained model yet)" (the overview's own configured fallback is Chronos-2) | `04a-release-admin-model-name.jpg`, `release-admin/format.test.ts` |
| F5 | "Release worker: Unavailable" unexplained, plus a network toast | The row had no explanation. The toast was **not reproduced**: 60 s on `/workspace/admin`, every request 200 (overview polled every 15 s), no toast, no console error from the page | A stopped worker row adds "Not running — jobs wait until it starts." | `04b-release-admin-worker-note.jpg`, `release-admin/format.test.ts` |
| F6 | Import mapping dropdowns wrap | **Not reproduced** with `atelier-kora-catalog.csv` at 970, 768 and 375 px, even with the old select rule put back. The only wrap mechanism found is F7's, which the F7 fix closes for long client headers too. | Covered by F7 | `06-import-mapping-970.jpg` |
| F7 | Settings → Network dropdown wraps | `appearance: base-select` lays the chosen label out as wrapping text; "Choose warehouse" broke onto two lines in the 163 px cell (126 px on phones) and spilled out of the 32 px box | Shared select rule keeps the label on one line and clips it like a native select | `07a-network-1280.jpg`, `07b-network-375.jpg`, `e2e/fashion-polish.spec.ts` |
| F8 | Ctrl K bar wraps at 970 / 862 px | Label (141 px) + Windows "Ctrl K" hint (50 px) need ~242 px; the box was 224 px (md) / 240 px (lg) and nothing stopped wrapping, so the hint broke at every width | No wrapping; hint from 1024 px up in a 256 px box; below that the label alone fits | `08a-topbar-970.png`, `e2e/fashion-polish.spec.ts` |
| F9 | Mobile drawer clips, routes unreachable | **Not reproduced** at 375 × 812: with every group open, all 16 drawer links scroll into view and take clicks. Live sales, Financial impact, Webhooks, Billing and Profile are hidden from the sidebar by design (`HIDDEN_ROUTES`) and reached from quick actions, page tabs and the profile menu. | None | `09-mobile-drawer-375.jpg`, `e2e/fashion-polish.spec.ts` |

## Known limits, not changed

- **Long select labels (F7).** In base-select the label sits in a browser part that ignores
  `text-overflow`, so a label far longer than its box is cut at the border and can run under the
  arrow. Seen only on the 375 px Network card's "Choose warehouse" placeholder (`07b`). Styling an
  authored `<selectedcontent>` would fix it; not done here.
- **F9 on real phones.** The drawer is `h-screen` (100vh). On phones whose toolbar overlaps the
  page, 100vh is taller than what is visible, which would hide the drawer's footer (Settings,
  Release admin). Chromium emulation cannot show this, so per the spec nothing was changed;
  `h-dvh` is the candidate fix if it is seen on a device.
- **Workers.** `start-dev.bat` now starts the forecast worker but not the release worker, which is
  why that row reads "Not running".
