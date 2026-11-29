# UI polish (sub-project F)

**Date:** 2026-11-29
**Status:** design delegated to Claude on 2026-11-29; the user's go-ahead on the C–F decisions is
recorded when they hand over `docs/superpowers/HANDOFF-hydrogen.md`
**Branch:** `feat/fashion-client-journey`

## Items and what the code shows (checked 2026-11-29)

| # | Item | Cause found in code | Status |
|---|---|---|---|
| F1 | Live Sales shows a green "Live" pill with no store connected | The pill reflects the WebSocket (`isConnected`), not `data.connected` (`pages/LiveSales.tsx`) | confirmed |
| F2 | AI summary says only "unavailable" when AI is off | `AISummary` treats `state: "disabled"` (reason `feature_disabled`) like any failure | confirmed |
| F3 | Onboarding's connector question has no submit | `OnboardingHelper` renders an input and a generic "Generate AI summary" button; nothing says the button answers the question | confirmed |
| F4 | Release Admin says "Native fallback" while forecasts use Chronos | `ModelVersion` and the intent rows print "Native fallback" when no trained version exists | confirmed |
| F5 | Release Admin "Release worker: Unavailable" with no explanation, plus a network toast | Health rows show `unavailable` when the release queue has no health key; `start-dev.bat` starts no workers; the toast source needs reproduction | partly confirmed |
| F6 | ImportUploader mapping grid / dropdowns wrap | Needs reproduction at the reported width | to reproduce |
| F7 | Settings → Network dropdown wraps | Needs reproduction | to reproduce |
| F8 | Ctrl K bar wraps at 970 px and 862 px | `SearchTrigger` in `TopBar`; needs reproduction | to reproduce |
| F9 | Mobile drawer clips and some routes cannot be reached | `Sidebar` mobile drawer; needs reproduction at 375 × 812 | to reproduce |

## Decisions (made for the user under delegation)

- **F-D1** Status pills say what is true: Live Sales reads "Not connected" (grey) without a store,
  "Live" (green) with a store and an open WebSocket, "Checking every 30 s" (grey) otherwise.
- **F-D2** AI off is a setting, not a failure: "AI summaries are turned off for this workspace. An
  owner or admin can turn them on in Settings → Workspace." with a link to
  `/workspace/settings?tab=workspace`.
- **F-D3** The onboarding helper has two clear actions: "Summarize my upload" and a question form
  with an "Ask" button that answers the typed question.
- **F-D4** Model names say what runs: "Chronos zero-shot (no trained model yet)" replaces "Native
  fallback". Health rows explain an unavailable worker: "Not running — jobs wait until it starts."
- **F-D5** Layout bugs are fixed at their cause after reproduction, each guarded by a Playwright
  check at the reported viewport (no horizontal overflow; one-line controls stay one line; every
  drawer link reachable).

## Testing

Vitest for F1–F4; Playwright (review harness `e2e/review.html`) for F6–F9 at 970, 862, 768 and
375 px widths; live QA screenshots for all nine.

## Out of scope

New features on any of these pages; a dev-stack change that starts the workers (noted for the
user, not done here).
